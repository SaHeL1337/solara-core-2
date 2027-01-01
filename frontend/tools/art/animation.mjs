// WebP frame assembly for mechanical loops. A fully composited first frame
// is followed by only the pixels that moved. When the outline changes,
// replace that rectangle instead, so moving parts cannot leave trails.
import { createRequire } from "node:module";
import { writeFile } from "node:fs/promises";
const sharp = createRequire(import.meta.url)("sharp");
function chunk(tag, data) {
  const b = Buffer.alloc(8 + data.length + (data.length % 2));
  b.write(tag);
  b.writeUInt32LE(data.length, 4);
  data.copy(b, 8);
  return b;
}
function fields(...values) {
  const data = Buffer.alloc(3 * values.length);
  values.forEach((v, i) => data.writeUIntLE(v, i * 3, 3));
  return data;
}
export async function animate(file, raw, width, delays) {
  const parts = [
    Buffer.from("WEBP"),
    chunk("VP8X", Buffer.concat([Buffer.from([18, 0, 0, 0]), fields(width - 1, width - 1)])),
    chunk("ANIM", Buffer.alloc(6)),
  ];
  const stride = width * width * 4;
  const last = Buffer.alloc(stride);
  for (let start = 0; start < raw.length; start += stride) {
    const duration = delays[start / stride];
    const frame = raw.subarray(start, start + stride);
    const delta = Buffer.alloc(stride);
    let l = width,
      r = -1,
      t = width,
      b = -1,
      replace = start === 0;
    for (let i = 0; i < stride; i += 4) {
      const alpha = frame[i + 3];
      if (!alpha && !last[i + 3]) continue;
      if (
        alpha === last[i + 3] &&
        Math.max(
          Math.abs(frame[i] - last[i]),
          Math.abs(frame[i + 1] - last[i + 1]),
          Math.abs(frame[i + 2] - last[i + 2]),
        ) < 14
      )
        continue;
      if (alpha < 255) replace = true;
      const x = (i / 4) % width,
        y = Math.floor(i / 4 / width);
      l = Math.min(l, x);
      r = Math.max(r, x);
      t = Math.min(t, y);
      b = Math.max(b, y);
      delta.writeUInt32LE(frame.readUInt32LE(i), i);
      last.writeUInt32LE(frame.readUInt32LE(i), i);
    }
    if (r < 0) {
      const prev = parts.at(-1);
      prev.writeUIntLE(prev.readUIntLE(20, 3) + duration, 20, 3);
      continue;
    }
    l &= ~1;
    t &= ~1;
    const w = r - l + 1,
      h = b - t + 1;
    const pic = await sharp(replace ? frame : delta, { raw: { width, height: width, channels: 4 } })
      .extract({ left: l, top: t, width: w, height: h })
      .webp({ quality: start ? 82 : 91, effort: 3 })
      .toBuffer();
    const data = [fields(l / 2, t / 2, w - 1, h - 1, duration), Buffer.from([replace ? 2 : 0])];
    for (let i = 12; i < pic.length;) {
      const length = pic.readUInt32LE(i + 4),
        end = i + 8 + length + (length % 2);
      if (pic.toString("ascii", i, i + 4) !== "VP8X") data.push(pic.subarray(i, end));
      i = end;
    }
    parts.push(chunk("ANMF", Buffer.concat(data)));
  }
  const out = chunk("RIFF", Buffer.concat(parts));
  await writeFile(file, out);
  return { size: out.length };
}
