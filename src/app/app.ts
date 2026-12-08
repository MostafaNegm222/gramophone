import {
  AfterViewInit, Component, ElementRef, OnDestroy, ViewChild, computed, signal,
} from '@angular/core';
import { GramophoneScene, type ControlCmd } from './scene/gramophone-scene';
import type { Track } from './scene/textures';
import { Library } from './library';

export type PlaybackMode = 'loop' | 'one' | 'shuffle';
const MODE_KEY = 'gramophone-mode';

function readMode(): PlaybackMode {
  try {
    const raw = localStorage.getItem(MODE_KEY);
    if (raw === 'one' || raw === 'shuffle' || raw === 'loop') return raw;
  } catch {
    /* storage blocked: default applies */
  }
  return 'loop';
}

function writeMode(m: PlaybackMode) {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {
    /* storage blocked: the mode lasts for this visit only */
  }
}

@Component({
  selector: 'app-root',
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements AfterViewInit, OnDestroy {
  @ViewChild('canvasHost', { static: true }) canvasHost!: ElementRef<HTMLDivElement>;
  @ViewChild('fileInput') fileInput?: ElementRef<HTMLInputElement>;

  tracks = signal<Track[]>([]);
  currentId = signal<string | null>(null);
  playing = signal(false);
  progress = signal(0);
  duration = signal(0);
  volume = signal(0.85);
  dragging = signal(false);
  uploading = signal(false);
  booting = signal(true);
  toast = signal<string | null>(null);
  confirmId = signal<string | null>(null);
  renamingId = signal<string | null>(null);
  showKeys = signal(false);
  muted = signal(false);
  private lastVolume = 0.85;
  mode = signal<PlaybackMode>(readMode());
  modeLabel = computed(() => (this.mode() === 'loop' ? 'Loop all' : this.mode() === 'one' ? 'Repeat one' : 'Shuffle'));
  modeIcon = computed(() => (this.mode() === 'loop' ? '↻' : this.mode() === 'one' ? '↻¹' : '⇄'));

  current = computed(() => this.tracks().find((t) => t.id === this.currentId()) ?? null);

  toggleKeys() {
    this.showKeys.update((v) => !v);
  }

  toggleMute() {
    if (this.muted()) {
      this.setVolume(this.lastVolume || 0.6);
      this.muted.set(false);
    } else {
      this.lastVolume = this.volume() || 0.6;
      this.setVolume(0);
      this.muted.set(true);
    }
  }

  nudgeVolume(delta: number) {
    const v = Math.min(1, Math.max(0, Math.round((this.volume() + delta) * 100) / 100));
    this.setVolume(v);
    this.muted.set(v === 0);
    this.showToast(`Volume ${Math.round(v * 100)}%`);
  }

  private setVolume(v: number) {
    this.volume.set(v);
    this.audio.volume = v;
  }

  seekToFraction(f: number) {
    const dur = this.duration();
    if (!dur || !Number.isFinite(dur)) return;
    const t = Math.min(dur, Math.max(0, dur * f));
    this.progress.set(t);
    this.audio.currentTime = t;
  }

  cycleMode() {
    const order: PlaybackMode[] = ['loop', 'one', 'shuffle'];
    const next = order[(order.indexOf(this.mode()) + 1) % order.length];
    this.mode.set(next);
    writeMode(next);
    this.showToast(next === 'loop' ? 'Looping the whole library' : next === 'one' ? 'Repeating this record' : 'Shuffling the library');
  }

  private scene!: GramophoneScene;
  private library = new Library();
  private audio = new Audio();
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;
  private raf = 0;
  private busy = false;
  private loading: Promise<void> | null = null;
  private pending: { id: string; autoplay: boolean } | null = null;
  private pendingPlay = false;
  private loadToken = 0;
  private toastTimer = 0;

  ngAfterViewInit() {
    this.audio.preload = 'auto';
    this.audio.volume = this.volume();

    this.scene = new GramophoneScene({
      container: this.canvasHost.nativeElement,
      getLevels: () => this.freqData as Uint8Array | null,
      onSelect: (id) => void this.selectTrack(id, true),
      onControl: (cmd) => void this.control(cmd),
    });

    this.audio.addEventListener('ended', this.onEnded);
    this.audio.addEventListener('loadedmetadata', this.onMeta);
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('dragover', this.onDragOver);
    document.addEventListener('drop', this.onDrop);

    this.installDebugHandle();
    void this.loadTracks();
    this.tick();
  }

  ngOnDestroy() {
    cancelAnimationFrame(this.raf);
    this.audio.removeEventListener('ended', this.onEnded);
    this.audio.removeEventListener('loadedmetadata', this.onMeta);
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('dragover', this.onDragOver);
    document.removeEventListener('drop', this.onDrop);
    this.audio.pause();
    this.scene?.dispose();
  }

  private async loadTracks() {
    try {
      const tracks = await this.library.init();
      this.tracks.set(tracks);
      this.scene.setTracks(this.tracks(), this.currentId());
    } catch (err) {
      this.showToast('Could not load the record library');
      console.error(err);
    } finally {
      this.booting.set(false);
    }
  }

  private async ensureGraph() {
    if (this.audioCtx) {
      // never await this: without a gesture the context can stay suspended forever
      if (this.audioCtx.state === 'suspended') void this.audioCtx.resume().catch(() => undefined);
      return;
    }
    const Ctx = window.AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    this.audioCtx = new Ctx();
    if (this.audioCtx.state === 'suspended') void this.audioCtx.resume().catch(() => undefined);
    const src = this.audioCtx.createMediaElementSource(this.audio);
    this.analyser = this.audioCtx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.72;
    src.connect(this.analyser);
    this.analyser.connect(this.audioCtx.destination);
    this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
  }

  private async setSource(track: Track): Promise<void> {
    const src = await this.library.url(track);
    return new Promise((resolve) => {
      const token = ++this.loadToken;
      const done = () => {
        this.audio.removeEventListener('loadedmetadata', done);
        if (token === this.loadToken) resolve();
      };
      this.audio.addEventListener('loadedmetadata', done);
      this.audio.src = src;
      this.audio.load();
      this.progress.set(0);
      this.duration.set(track.duration ?? 0);
      setTimeout(done, 2500);
    });
  }

  /**
   * Requested order: lift the record on the platter back into its own cover, hang
   * that cover on the shelf, then open the new cover and carry its record down.
   * A plain click leaves it stopped, so START is what makes it spin; next/previous
   * while playing keeps playing.
   */
  async selectTrack(id: string, autoplay = this.playing()) {
    // a click during a swap is remembered, not thrown away
    if (this.busy) {
      this.pending = { id, autoplay };
      return;
    }
    const track = this.tracks().find((t) => t.id === id);
    if (!track) return;
    if (id === this.currentId() && this.scene.getState().discSeated) {
      if (autoplay && !this.playing()) await this.playAudio();
      return;
    }
    this.busy = true;
    const run = this.loadTrack(track, autoplay);
    this.loading = run;
    try {
      await run;
    } finally {
      this.busy = false;
      this.loading = null;
      const queued = this.pending;
      const wantsPlay = this.pendingPlay;
      this.pending = null;
      this.pendingPlay = false;
      if (queued) void this.selectTrack(queued.id, queued.autoplay);
      else if (wantsPlay) await this.playAudio();
    }
  }

  /** The body of a track swap: eject, open, seat, load, optionally play. */
  private async loadTrack(track: Track, autoplay: boolean) {
    {
      this.audio.pause();
      this.playing.set(false);
      this.scene.setPlaying(false);
      this.scene.setSpinning(false);
      if (this.scene.getState().discSeated) {
        this.audio.currentTime = 0;
        await this.scene.ejectTrack();
      }
      this.currentId.set(track.id);
      this.scene.setActive(track.id);
      await this.scene.presentTrack(track);
      await this.setSource(track);
      if (autoplay) await this.playAudio();
    }
  }

  async start() {
    if (!this.currentId()) {
      const first = this.tracks()[0];
      if (first) await this.selectTrack(first.id, true);
      else this.showToast('Add a record first');
      return;
    }
    // A press during the swap is queued, not dropped.
    if (this.busy || this.loading) {
      this.pendingPlay = true;
      return;
    }
    await this.playAudio();
  }

  /** The actual play call. Kept separate so loading a track can start it while `busy` is held. */
  private async playAudio() {
    await this.ensureGraph();
    try {
      await this.audio.play();
      this.playing.set(true);
      this.scene.setSpinning(true);
      this.scene.setPlaying(true);
    } catch {
      this.showToast('The browser blocked playback — tap START again');
    }
  }

  pause() {
    this.pendingPlay = false;   // a press made during a swap must not start it later
    this.audio.pause();
    this.playing.set(false);
    this.scene.setSpinning(false);
    this.scene.setPlaying(false);
  }

  stop() {
    this.pendingPlay = false;
    this.audio.pause();
    this.audio.currentTime = 0;
    this.progress.set(0);
    this.playing.set(false);
    this.scene.setSpinning(false);
    this.scene.setPlaying(false);
  }

  private step(delta: number) {
    const list = this.tracks();
    if (!list.length) return;
    const idx = list.findIndex((t) => t.id === this.currentId());
    const next = list[(idx + delta + list.length) % list.length];
    if (next) void this.selectTrack(next.id, true);
  }

  async control(cmd: ControlCmd) {
    switch (cmd) {
      case 'start': return this.start();
      case 'pause': return this.pause();
      case 'stop': return this.stop();
      case 'next': return this.step(1);
      case 'prev': return this.step(-1);
    }
  }

  onSeek(e: Event) {
    const v = Number((e.target as HTMLInputElement).value);
    this.progress.set(v);
    if (Number.isFinite(this.audio.duration)) this.audio.currentTime = Math.min(v, this.audio.duration);
  }

  onVolume(e: Event) {
    const v = Number((e.target as HTMLInputElement).value);
    this.volume.set(v);
    this.audio.volume = v;
  }

  askRename(id: string | null) {
    this.confirmId.set(null);
    this.renamingId.set(id);
  }

  cancelRename() {
    this.renamingId.set(null);
  }

  async commitRename(id: string, value: string) {
    const track = this.tracks().find((t) => t.id === id);
    this.renamingId.set(null);
    if (!track) return;
    const clean = (value || '').trim();
    if (!clean || clean === track.title) return;
    try {
      await this.library.rename(track, clean);
      this.tracks.update((list) => list.map((t) => (t.id === id ? { ...t, title: clean } : t)));
      this.scene.setTracks(this.tracks(), this.currentId());
      this.showToast(`Renamed to "${clean}"`);
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : 'Could not rename that record');
    }
  }

  /** Two steps, so a stray click cannot wipe a record. */
  askRemove(id: string | null) {
    this.confirmId.set(id);
  }

  async remove(id: string) {
    const track = this.tracks().find((t) => t.id === id);
    if (!track) return;
    this.confirmId.set(null);
    if (this.busy) {
      this.showToast('One moment — the record is still moving');
      return;
    }
    this.busy = true;
    try {
      if (this.currentId() === id) {
        this.pause();
        if (this.scene.getState().discSeated) await this.scene.ejectTrack();
        this.currentId.set(null);
        this.scene.setActive(null);
        this.audio.removeAttribute('src');
        this.audio.load();
        this.progress.set(0);
        this.duration.set(0);
      }
      await this.library.remove(track);
      this.tracks.update((list) => list.filter((t) => t.id !== id));
      this.scene.setTracks(this.tracks(), this.currentId());
      this.showToast(`"${track.title}" removed from the library`);
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : 'Could not remove that record');
    } finally {
      this.busy = false;
    }
  }

  async onFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) await this.upload(file);
    input.value = '';
  }

  private async upload(file: File) {
    if (!file.type.startsWith('audio/') && !/\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(file.name)) {
      this.showToast('That file is not audio');
      return;
    }
    this.uploading.set(true);
    try {
      const title = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
      const track = await this.library.upload(file, title);
      this.tracks.update((list) => [...list, track]);
      this.scene.setTracks(this.tracks(), this.currentId());
      this.showToast(`"${track.title}" added to the library`);
      if (!this.currentId()) void this.selectTrack(track.id);
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      this.uploading.set(false);
    }
  }

  private onDragOver = (e: DragEvent) => {
    if (e.dataTransfer?.types.includes('Files')) e.preventDefault();
  };

  private onDrop = (e: DragEvent) => {
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    e.preventDefault();
    void this.upload(file);
  };

  private onEnded = () => {
    const list = this.tracks();
    const idx = list.findIndex((t) => t.id === this.currentId());
    if (!list.length || idx < 0) return;
    const mode = this.mode();

    // repeat one: the same record plays again from the start, it never leaves the platter
    if (mode === 'one') {
      this.audio.currentTime = 0;
      void this.playAudio();
      return;
    }

    let next: Track | undefined;
    if (mode === 'shuffle' && list.length > 1) {
      const others = list.filter((t) => t.id !== list[idx].id);
      next = others[Math.floor(Math.random() * others.length)];
    } else {
      next = list[(idx + 1) % list.length];   // loop all: past the last record, back to the first
    }
    if (!next) return;
    if (next.id === list[idx].id) {
      this.audio.currentTime = 0;
      void this.playAudio();
      return;
    }
    // same motion as pressing next: this record goes back in its sleeve, the next comes out playing
    void this.selectTrack(next.id, true);
  };


  private onMeta = () => {
    if (Number.isFinite(this.audio.duration) && this.audio.duration > 0) {
      this.duration.set(this.audio.duration);
    }
  };

  private onKey = (e: KeyboardEvent) => {
    // never fire while he is typing a name
    const el = e.target as HTMLElement | null;
    const tag = el?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) {
      if (e.code === 'Escape') (el as HTMLElement).blur();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;

    switch (e.code) {
      case 'Space':
        e.preventDefault();
        if (this.playing()) this.pause();
        else void this.start();
        return;
      case 'ArrowRight':
        e.preventDefault();
        this.step(1);
        return;
      case 'ArrowLeft':
        e.preventDefault();
        this.step(-1);
        return;
      case 'ArrowUp':
        e.preventDefault();
        this.nudgeVolume(0.05);
        return;
      case 'ArrowDown':
        e.preventDefault();
        this.nudgeVolume(-0.05);
        return;
      case 'KeyM':
        this.toggleMute();
        return;
      case 'KeyS':
        this.stop();
        this.showToast('Stopped');
        return;
      case 'KeyL':
        this.cycleMode();
        return;
      case 'KeyR': {
        const id = this.currentId();
        if (id) this.askRename(id);
        else this.showToast('Pick a record first');
        return;
      }
      case 'KeyK':
        this.toggleKeys();
        return;
      case 'Home':
        e.preventDefault();
        this.seekToFraction(0);
        return;
      case 'End':
        e.preventDefault();
        this.seekToFraction(1);
        return;
      case 'Escape':
        this.showKeys.set(false);
        this.renamingId.set(null);
        this.confirmId.set(null);
        return;
      default:
        break;
    }
    if (/^Digit[0-9]$/.test(e.code)) {
      const n = Number(e.code.slice(5));
      this.seekToFraction(n / 10);
    }
  };

  showToast(msg: string) {
    this.toast.set(msg);
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.set(null), 3600);
  }

  fmt(sec: number | null | undefined) {
    if (sec == null || !Number.isFinite(sec) || sec < 0) return '0:00';
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  private tick = () => {
    this.raf = requestAnimationFrame(this.tick);
    if (this.analyser && this.freqData) this.analyser.getByteFrequencyData(this.freqData);
    if (!this.dragging()) {
      const t = this.audio.currentTime;
      if (Number.isFinite(t) && Math.abs(t - this.progress()) > 0.08) this.progress.set(t);
    }
    if (Number.isFinite(this.audio.duration) && this.audio.duration > 0 &&
        Math.abs(this.audio.duration - this.duration()) > 0.2) {
      this.duration.set(this.audio.duration);
    }
  };

  private installDebugHandle() {
    (window as any).__gramo = {
      state: () => ({
        scene: this.scene.getState(),
        audio: {
          src: this.audio.currentSrc,
          paused: this.audio.paused,
          currentTime: this.audio.currentTime,
          duration: this.audio.duration,
          volume: this.audio.volume,
          readyState: this.audio.readyState,
        },
        ui: {
          currentId: this.currentId(),
          playing: this.playing(),
          progress: this.progress(),
          duration: this.duration(),
          volume: this.volume(),
          tracks: this.tracks().map((t) => ({ id: t.id, title: t.title, duration: t.duration })),
          busy: this.busy,
          uploading: this.uploading(),
        },
        energy: this.freqData ? Array.from(this.freqData).reduce((a, b) => a + b, 0) : 0,
      }),
      control: (c: ControlCmd) => this.control(c),
      select: (id: string) => this.selectTrack(id),
      remove: (id: string) => this.remove(id),
      confirmId: () => this.confirmId(),
      mode: () => this.mode(),
      cycleMode: () => this.cycleMode(),
      rename: (id: string, title: string) => this.commitRename(id, title),
      scene: () => this.scene,
      freeze: (b: boolean) => this.scene.debugFreeze(b),
    };
  }
}
