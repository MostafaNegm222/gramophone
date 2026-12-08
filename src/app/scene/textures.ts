import * as THREE from 'three';

export interface Track {
  id: string;
  title: string;
  artist: string | null;
  duration: number | null;
  createdAt?: string;
}

const SERIF = '"Iowan Old Style", "Palatino Linotype", Georgia, "Times New Roman", serif';
const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return { c, ctx };
}

function finish(c: HTMLCanvasElement, opts: { srgb?: boolean; aniso?: number } = {}) {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = opts.aniso ?? 8;
  tex.needsUpdate = true;
  return tex;
}

export function woodTexture(base = '#4a2f1c', dark = '#2a1a0f'): THREE.Texture {
  const { c, ctx } = canvas(512, 512);
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0, dark);
  g.addColorStop(0.5, base);
  g.addColorStop(1, dark);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);

  // grain
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 512;
    const w = 0.4 + Math.random() * 1.8;
    const a = 0.02 + Math.random() * 0.07;
    ctx.strokeStyle = Math.random() > 0.5 ? `rgba(0,0,0,${a})` : `rgba(255,214,170,${a * 0.55})`;
    ctx.lineWidth = w;
    ctx.beginPath();
    let y = 0;
    let xx = x;
    while (y < 512) {
      y += 18 + Math.random() * 26;
      xx += (Math.random() - 0.5) * 6;
      ctx.lineTo(xx, y);
    }
    ctx.stroke();
  }
  // knots
  for (let k = 0; k < 3; k++) {
    const cx = Math.random() * 512;
    const cy = Math.random() * 512;
    for (let r = 3; r < 26; r += 3) {
      ctx.strokeStyle = `rgba(0,0,0,0.06)`;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 0.6, r * 1.6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  const tex = finish(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function feltTexture(): THREE.Texture {
  const { c, ctx } = canvas(256, 256);
  ctx.fillStyle = '#17151a';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.045})`;
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 1, 1);
  }
  return finish(c);
}

export function floorTexture(): THREE.Texture {
  const { c, ctx } = canvas(1024, 1024);
  const g = ctx.createRadialGradient(512, 512, 40, 512, 512, 512);
  g.addColorStop(0, '#241a12');
  g.addColorStop(0.35, '#171009');
  g.addColorStop(1, '#050403');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 1024);
  // floorboards
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  for (let x = 0; x < 1024; x += 128) {
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 1024);
    ctx.stroke();
  }
  return finish(c);
}


export function soundboxTexture(): THREE.Texture {
  const S = 256;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = '#c9ced2';
  ctx.fillRect(0, 0, S, S);
  ctx.strokeStyle = '#5c6165';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, 24 + i * 22, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = '#6d7276';
  for (let a = 0; a < 12; a++) {
    const ang = (a / 12) * Math.PI * 2;
    ctx.beginPath();
    ctx.ellipse(S / 2 + Math.cos(ang) * 60, S / 2 + Math.sin(ang) * 60, 5, 12, ang, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#3d4144';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, 14, 0, Math.PI * 2);
  ctx.arc(S / 2, S / 2, 14, 0, Math.PI * 2);
  ctx.fill();
  return finish(c);
}

export function wallTexture(): THREE.Texture {
  const { c, ctx } = canvas(512, 512);
  ctx.fillStyle = '#2a2018';
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4200; i++) {
    const a = Math.random() * 0.05;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,230,200,${a})` : `rgba(0,0,0,${a * 1.6})`;
    ctx.fillRect(Math.random() * 512, Math.random() * 512, 2 + Math.random() * 3, 2 + Math.random() * 3);
  }
  // subtle damask-ish vertical striping so the wall is not flat
  for (let x = 0; x < 512; x += 64) {
    ctx.fillStyle = 'rgba(255,220,180,0.022)';
    ctx.fillRect(x, 0, 26, 512);
  }
  const tex = finish(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export function shelfWoodTexture(): THREE.Texture {
  return woodTexture('#4a2f1a', '#241408');
}

export function backgroundTexture(): THREE.Texture {
  const { c, ctx } = canvas(1024, 1024);
  ctx.fillStyle = '#050403';
  ctx.fillRect(0, 0, 1024, 1024);
  const g = ctx.createRadialGradient(500, 620, 30, 500, 620, 620);
  g.addColorStop(0, '#2a1a0d');
  g.addColorStop(0.32, '#150d07');
  g.addColorStop(0.62, '#0a0604');
  g.addColorStop(1, '#040302');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 1024);
  // faint vertical falloff so the top of the frame sits back
  const v = ctx.createLinearGradient(0, 0, 0, 1024);
  v.addColorStop(0, 'rgba(0,0,0,0.55)');
  v.addColorStop(0.45, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = v;
  ctx.fillRect(0, 0, 1024, 1024);
  const tex = finish(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

export function nameplateTexture(): THREE.Texture {
  const { c, ctx } = canvas(512, 128);
  ctx.fillStyle = '#1a1208';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = 'rgba(201,162,39,0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#d8b263';
  ctx.font = `600 46px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.letterSpacing = '8px';
  ctx.fillText('GRAMOPHONE', 256, 58);
  ctx.font = `400 15px ${SANS}`;
  ctx.fillStyle = 'rgba(216,178,99,0.6)';
  ctx.letterSpacing = '4px';
  ctx.fillText('MODEL 3 · SHELLAC', 256, 96);
  return finish(c);
}

export function headerTexture(): THREE.Texture {
  const { c, ctx } = canvas(512, 128);
  ctx.clearRect(0, 0, 512, 128);
  ctx.fillStyle = '#e8d3a3';
  ctx.font = `600 40px ${SERIF}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('RECORD LIBRARY', 16, 40);
  ctx.fillStyle = 'rgba(232,211,163,0.45)';
  ctx.font = `400 20px ${SANS}`;
  ctx.fillText('CLICK A NAME TO PLAY', 16, 82);
  ctx.strokeStyle = 'rgba(201,162,39,0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(16, 100);
  ctx.lineTo(496, 100);
  ctx.stroke();
  return finish(c);
}

export function buttonTexture(label: string, glyph: string): THREE.Texture {
  const { c, ctx } = canvas(256, 96);
  ctx.clearRect(0, 0, 256, 96);
  const bg = ctx.createLinearGradient(0, 0, 0, 96);
  bg.addColorStop(0, '#2a1e10');
  bg.addColorStop(1, '#150d05');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = 'rgba(201,162,39,0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(3, 3, 250, 90);
  ctx.fillStyle = '#e8c877';
  ctx.font = `400 30px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(glyph, 128, 30);
  ctx.fillStyle = '#f4e4c2';
  ctx.font = `600 23px ${SANS}`;
  ctx.letterSpacing = '2px';
  ctx.fillText(label, 128, 68);
  return finish(c);
}

function formatTime(s: number | null | undefined) {
  if (!s || !Number.isFinite(s)) return '--:--';
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}

/** A row in the vertical record library. */
export function rowTexture(track: Track, index: number, active: boolean): THREE.Texture {
  const W = 1024;
  const H = 160;
  const { c, ctx } = canvas(W, H);
  ctx.clearRect(0, 0, W, H);

  ctx.fillStyle = active ? 'rgba(201,162,39,0.24)' : 'rgba(255,236,200,0.085)';
  ctx.fillRect(0, 0, W, H);
  if (active) {
    ctx.fillStyle = '#c9a227';
    ctx.fillRect(0, 0, 8, H);
  }

  // index number
  ctx.fillStyle = active ? '#e8c877' : 'rgba(232,211,163,0.42)';
  ctx.font = `400 34px ${SERIF}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index + 1).padStart(2, '0'), 30, 62);

  // title
  ctx.fillStyle = active ? '#fff8e8' : '#f6e8cc';
  ctx.font = `600 40px ${SERIF}`;
  const title = track.title.length > 30 ? track.title.slice(0, 29) + '…' : track.title;
  ctx.fillText(title, 110, 58);

  // artist + duration
  ctx.fillStyle = 'rgba(232,211,163,0.62)';
  ctx.font = `400 25px ${SANS}`;
  ctx.fillText((track.artist || 'Unknown').toUpperCase(), 110, 112);

  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(232,211,163,0.5)';
  ctx.font = `400 26px ${SANS}`;
  ctx.fillText(formatTime(track.duration), W - 28, 62);

  ctx.strokeStyle = 'rgba(201,162,39,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(24, H - 2);
  ctx.lineTo(W - 24, H - 2);
  ctx.stroke();

  return finish(c);
}

export function emptyLibraryTexture(): THREE.Texture {
  const { c, ctx } = canvas(1024, 320);
  ctx.clearRect(0, 0, 1024, 320);
  ctx.fillStyle = 'rgba(232,211,163,0.55)';
  ctx.font = `400 40px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.fillText('The library is empty.', 512, 130);
  ctx.font = `400 26px ${SANS}`;
  ctx.fillStyle = 'rgba(232,211,163,0.35)';
  ctx.fillText('Upload an audio file to press your first record.', 512, 190);
  return finish(c);
}

/** Album sleeve artwork for a track. */
export function coverArtTexture(track: Track, hue = 28): THREE.Texture {
  const S = 1024;
  const { c, ctx } = canvas(S, S);
  const g = ctx.createLinearGradient(0, 0, S, S);
  const h2 = (hue + 40) % 360;
  g.addColorStop(0, `hsl(${hue}, 38%, 16%)`);
  g.addColorStop(0.55, `hsl(${h2}, 30%, 10%)`);
  g.addColorStop(1, `hsl(${hue}, 45%, 22%)`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);

  // vintage sunburst rays
  ctx.save();
  ctx.translate(S / 2, S / 2);
  for (let i = 0; i < 48; i++) {
    ctx.rotate((Math.PI * 2) / 48);
    ctx.fillStyle = i % 2 ? 'rgba(232,196,120,0.045)' : 'rgba(0,0,0,0.05)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(S, -26);
    ctx.lineTo(S, 26);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // groove rings
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  for (let r = 90; r < 460; r += 7) {
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // frame
  ctx.strokeStyle = 'rgba(201,162,39,0.55)';
  ctx.lineWidth = 6;
  ctx.strokeRect(38, 38, S - 76, S - 76);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(56, 56, S - 112, S - 112);

  // label block
  ctx.fillStyle = 'rgba(10,8,6,0.62)';
  ctx.fillRect(96, S - 380, S - 192, 250);
  ctx.strokeStyle = 'rgba(201,162,39,0.4)';
  ctx.lineWidth = 2;
  ctx.strokeRect(96, S - 380, S - 192, 250);

  ctx.fillStyle = '#f0dcb4';
  ctx.textAlign = 'center';
  ctx.font = `600 62px ${SERIF}`;
  const words = track.title.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > 16 && line) {
      lines.push(line.trim());
      line = w;
    } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  lines.slice(0, 2).forEach((l, i) => ctx.fillText(l, S / 2, S - 310 + i * 70));

  ctx.font = `400 26px ${SANS}`;
  ctx.fillStyle = 'rgba(232,211,163,0.72)';
  ctx.fillText((track.artist || 'Unknown Artist').toUpperCase(), S / 2, S - 178);

  // top mark
  ctx.fillStyle = 'rgba(201,162,39,0.85)';
  ctx.font = `600 22px ${SANS}`;
  ctx.letterSpacing = '10px';
  ctx.fillText('SHELLAC', S / 2, 110);
  return finish(c);
}

/** The record face: grooves + center label with the track title. */
export function discFaceTexture(track: Track): THREE.Texture {
  const S = 1024;
  const { c, ctx } = canvas(S, S);
  ctx.fillStyle = '#0b0b0d';
  ctx.fillRect(0, 0, S, S);

  // grooves
  for (let r = 150; r < 505; r += 3.2) {
    const a = 0.06 + Math.random() * 0.13;
    ctx.strokeStyle = `rgba(150,150,160,${a})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  // sheen
  const sh = ctx.createLinearGradient(0, 0, S, S);
  sh.addColorStop(0, 'rgba(255,255,255,0.05)');
  sh.addColorStop(0.45, 'rgba(255,255,255,0)');
  sh.addColorStop(1, 'rgba(255,255,255,0.07)');
  ctx.fillStyle = sh;
  ctx.fillRect(0, 0, S, S);

  // label
  ctx.fillStyle = '#b8402f';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, 168, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(240,220,180,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, 158, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = '#f4e4c2';
  ctx.textAlign = 'center';
  ctx.font = `600 30px ${SERIF}`;
  const t = track.title.length > 20 ? track.title.slice(0, 19) + '…' : track.title;
  ctx.fillText(t, S / 2, S / 2 - 30);
  ctx.font = `400 20px ${SANS}`;
  ctx.fillStyle = 'rgba(244,228,194,0.8)';
  ctx.fillText((track.artist || '').toUpperCase().slice(0, 22), S / 2, S / 2 + 8);
  ctx.font = `400 15px ${SANS}`;
  ctx.fillStyle = 'rgba(244,228,194,0.55)';
  ctx.fillText('33 ⅓ RPM', S / 2, S / 2 + 44);

  // spindle hole
  ctx.fillStyle = '#050505';
  ctx.beginPath();
  ctx.arc(S / 2, S / 2, 12, 0, Math.PI * 2);
  ctx.fill();
  return finish(c);
}

/**
 * The printed spine of a thin cardboard record sleeve: matte paper, ink,
 * a paper fold at the top and bottom. No board, no gold foil.
 */
export function spineTexture(track: Track, index = 0): THREE.Texture {
  const W = 96;
  const H = 900;
  const { c, ctx } = canvas(W, H);

  // muted sleeve papers, the way a shelf of old singles looks
  const papers: [string, string, string][] = [
    ['#b9a689', '#8e7a5c', '#3a2c1d'], // aged cream
    ['#8c3a2c', '#65251b', '#f0e3cc'], // faded red
    ['#4a5a44', '#32402e', '#eee6cf'], // sage
    ['#3f4a5e', '#2a3342', '#e9e2cf'], // dusty blue
    ['#a5793c', '#7a5525', '#f6ecd4'], // mustard
    ['#6b4a5c', '#4a3040', '#f0e4d2'], // plum
  ];
  const [paper, shade, ink] = papers[index % papers.length];

  // flat printed paper, faintly uneven
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, shade);
  g.addColorStop(0.35, paper);
  g.addColorStop(0.7, paper);
  g.addColorStop(1, shade);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // paper grain and a little age
  for (let i = 0; i < 1500; i++) {
    const a = Math.random() * 0.05;
    ctx.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
    ctx.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 2 + Math.random() * 4);
  }
  ctx.fillStyle = 'rgba(120,95,60,0.07)';
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.ellipse(Math.random() * W, Math.random() * H, 8 + Math.random() * 18, 6 + Math.random() * 14, Math.random(), 0, Math.PI * 2);
    ctx.fill();
  }

  // the folded paper edges of the sleeve, left and right
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(0, 0, 3, H);
  ctx.fillRect(W - 3, 0, 3, H);
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(3, 0, 1.5, H);
  ctx.fillRect(W - 4.5, 0, 1.5, H);

  // printed rule, thin ink line, not foil
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.55;
  ctx.fillRect(12, 26, W - 24, 1.5);
  ctx.fillRect(12, H - 40, W - 24, 1.5);
  ctx.globalAlpha = 1;

  // title running down the spine
  const title = track.title.toUpperCase();
  ctx.save();
  ctx.translate(W * 0.63, 54);
  ctx.rotate(Math.PI / 2);
  let size = 30;
  ctx.font = `500 ${size}px ${SANS}`;
  while (ctx.measureText(title).width > H - 170 && size > 14) {
    size -= 1;
    ctx.font = `500 ${size}px ${SANS}`;
  }
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 0, 0);
  ctx.restore();

  // a small printed catalogue line at the foot
  ctx.save();
  ctx.translate(W * 0.3, H - 90);
  ctx.rotate(Math.PI / 2);
  ctx.font = `500 15px ${SANS}`;
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.72;
  ctx.textBaseline = 'middle';
  ctx.fillText(`SHELLAC ${String(index + 1).padStart(3, '0')}`, 0, 0);
  ctx.restore();

  return finish(c, { aniso: 16 });
}
