// Encode new uploads as serial AES-128 HLS renditions for the small VPS.
// Existing single-rendition assets are read unchanged by routes/video.js.
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { db } = require('./db');

let FFMPEG = 'ffmpeg';
try { FFMPEG = require('ffmpeg-static') || FFMPEG; } catch (_) {}
const profiles = [
  { height: 360, videoKbps: 550, audioKbps: 64 },
  { height: 480, videoKbps: 1000, audioKbps: 80 },
  { height: 720, videoKbps: 1900, audioKbps: 96 },
  { height: 1080, videoKbps: 3200, audioKbps: 128 },
];

function probe(file) {
  return new Promise((resolve, reject) => execFile(FFMPEG, ['-hide_banner', '-i', file], (error, out, err) => {
    const raw = String(err || '');
    const d = raw.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const resolution = raw.match(/Video:.*?\b(\d{2,5})x(\d{2,5})\b/);
    if (!d || !resolution) return reject(new Error('Could not read video duration or resolution.'));
    resolve({ duration: Math.round(+d[1] * 3600 + +d[2] * 60 + +d[3]), width: +resolution[1], height: +resolution[2] });
  }));
}

function selectedProfiles(sourceHeight) {
  const allow1080 = /^(1|true|yes)$/i.test(process.env.VIDEO_1080 || '');
  const selected = profiles.filter(p => p.height <= sourceHeight && (p.height < 1080 || allow1080));
  if (!selected.length) selected.push({ height: sourceHeight % 2 ? sourceHeight - 1 : sourceHeight, videoKbps: 450, audioKbps: 64 });
  return selected;
}

function encodeOne(input, output, profile, onProgress, active) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(output, { recursive: true });
    const key = crypto.randomBytes(16), iv = crypto.randomBytes(16).toString('hex');
    fs.writeFileSync(path.join(output, 'enc.key'), key);
    fs.writeFileSync(path.join(output, 'keyinfo'), `enc.key\n${path.join(output, 'enc.key').replace(/\\/g, '/')}\n${iv}\n`);
    const args = ['-hide_banner', '-nostdin', '-y', '-threads', '2', '-i', input,
      '-vf', `scale=-2:${profile.height}:flags=lanczos`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
      '-maxrate', `${profile.videoKbps}k`, '-bufsize', `${profile.videoKbps * 2}k`, '-force_key_frames', 'expr:gte(t,n_forced*6)', '-sc_threshold', '0',
      '-c:a', 'aac', '-b:a', `${profile.audioKbps}k`, '-ac', '2', '-hls_time', '6', '-hls_playlist_type', 'vod',
      '-hls_flags', 'independent_segments', '-hls_key_info_file', path.join(output, 'keyinfo'),
      '-hls_segment_filename', path.join(output, 'seg%05d.ts'), path.join(output, 'index.m3u8')];
    const child = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] }); active(child);
    let tail = '';
    child.stderr.on('data', chunk => { tail = (tail + chunk).slice(-4000); const m = tail.match(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g); if (m?.length) onProgress(m[m.length - 1]); });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve() : reject(new Error('ffmpeg failed: ' + tail.slice(-500))));
  });
}

async function encodeAdaptive(videoId, input, dir, { onProgress = () => {}, active = () => {} } = {}) {
  const src = await probe(input), selected = selectedProfiles(src.height), variants = [];
  db.prepare('DELETE FROM video_renditions WHERE video_id=?').run(videoId);
  for (let i = 0; i < selected.length; i++) {
    const p = selected[i], name = `q${p.height}`, output = path.join(dir, name);
    await encodeOne(input, output, p, t => onProgress({ variant: name, index: i, total: selected.length, time: t, duration: src.duration }), active);
    fs.rmSync(path.join(output, 'keyinfo'), { force: true });
    const playlist = fs.readFileSync(path.join(output, 'index.m3u8'), 'utf8');
    if (!playlist.includes('#EXT-X-ENDLIST') || !playlist.includes('enc.key')) throw new Error(`Incomplete HLS output: ${name}`);
    const segments = fs.readdirSync(output).filter(n => /^seg\d+\.ts$/.test(n));
    if (!segments.length) throw new Error(`No HLS segments: ${name}`);
    const width = Math.max(2, Math.round(src.width * p.height / src.height / 2) * 2);
    const bytes = segments.reduce((total, n) => total + fs.statSync(path.join(output, n)).size, 0);
    db.prepare('INSERT INTO video_renditions(video_id,height,width,bitrate,size_bytes,segment_count,duration_s) VALUES (?,?,?,?,?,?,?)')
      .run(videoId, p.height, width, Math.round(bytes * 8 / Math.max(1, src.duration)), bytes, segments.length, src.duration);
    variants.push({ name, height: p.height, width, bandwidth: (p.videoKbps + p.audioKbps) * 1000 });
  }
  const master = '#EXTM3U\n#EXT-X-VERSION:3\n' + variants.map(v => `#EXT-X-STREAM-INF:BANDWIDTH=${v.bandwidth},RESOLUTION=${v.width}x${v.height}\n${v.name}/index.m3u8\n`).join('');
  fs.writeFileSync(path.join(dir, 'index.m3u8'), master);
  return { duration: src.duration, variants };
}

module.exports = { probe, selectedProfiles, encodeAdaptive };
