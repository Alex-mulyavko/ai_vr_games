import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { posix } from "node:path";
import sharp from "sharp";
import { FloatType } from "three";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { MeshoptEncoder, MeshoptDecoder } from "meshoptimizer";

// Radiance scanlines encode four separate channels in literal and repeated runs.
function scanline(channel, out) {
  let i = 0;
  while (i < channel.length) {
    let end = i + 1;
    while (end < channel.length && end - i < 127 && channel[end] === channel[i])
      end++;
    if (end - i >= 4) out.push(128 + end - i, channel[i]);
    else {
      while (end < channel.length && end - i < 128) {
        if (
          channel[end] === channel[end + 1] &&
          channel[end] === channel[end + 2] &&
          channel[end] === channel[end + 3]
        )
          break;
        end++;
      }
      out.push(end - i, ...channel.subarray(i, end));
    }
    i = end;
  }
}

// Average linear radiance before re-encoding RGBE, retaining bright highlights.
function panorama(src) {
  const loader = new HDRLoader().setDataType(FloatType);
  const {
    width: w,
    height: h,
    data,
  } = loader.parse(
    src.buffer.slice(src.byteOffset, src.byteOffset + src.length),
  );
  if (w <= 1024) return src;
  assert.equal(w, 2048);
  assert.equal(h, 1024);
  const width = w / 2,
    height = h / 2;
  const chunks = [
    Buffer.from(
      `#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y ${height} +X ${width}\n`,
    ),
  ];
  const channels = Array.from({ length: 4 }, () => new Uint8Array(width));
  const rgb = [0, 0, 0];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      for (let c = 0; c < 3; c++) {
        const i = 8 * (y * w + x) + c;
        rgb[c] =
          (data[i] + data[i + 4] + data[i + 4 * w] + data[i + 4 * w + 4]) *
          0.25;
      }
      const max = Math.max(...rgb),
        exponent = max ? Math.ceil(Math.log2(max)) : 0;
      const scale = 255 / 2 ** exponent;
      for (let c = 0; c < 3; c++) channels[c][x] = Math.round(rgb[c] * scale);
      channels[3][x] = max ? 128 + exponent : 0;
    }
    const row = [2, 2, width >> 8, width & 255];
    for (const channel of channels) scanline(channel, row);
    chunks.push(Buffer.from(row));
  }
  const result = Buffer.concat(chunks);
  assert.equal(
    loader.parse(
      result.buffer.slice(result.byteOffset, result.byteOffset + result.length),
    ).width,
    width,
  );
  return result;
}

async function model(key, files) {
  const gltf = JSON.parse(await readFile("public/" + key, "utf8"));
  const relative = (uri) => posix.join(posix.dirname(key), uri);
  const mesh = "EXT_meshopt_compression",
    webp = "EXT_texture_webp";
  assert.equal(gltf.buffers.length, 1);
  const buffer = gltf.buffers[0],
    binKey = relative(buffer.uri);
  const raw = await readFile("public/" + binKey);
  const chunks = [];
  let size = 0;
  await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
  for (const [i, view] of gltf.bufferViews.entries()) {
    const { count } = gltf.accessors.find((a) => a.bufferView === i);
    const stride = view.byteLength / count;
    const mode = view.target === 34963 ? "INDICES" : "ATTRIBUTES";
    const start = view.byteOffset ?? 0;
    const input = raw.subarray(start, start + view.byteLength);
    const bytes = MeshoptEncoder.encodeGltfBuffer(input, count, stride, mode);
    const check = new Uint8Array(input.length);
    MeshoptDecoder.decodeGltfBuffer(check, count, stride, bytes, mode);
    assert(input.equals(check), "Mesh compression changed " + binKey);
    view.buffer = 1;
    view.extensions = {
      [mesh]: {
        buffer: 0,
        byteOffset: size,
        byteLength: bytes.length,
        byteStride: stride,
        count,
        mode,
      },
    };
    const padding = Buffer.alloc((4 - (bytes.length % 4)) % 4);
    chunks.push(bytes, padding);
    size += bytes.length + padding.length;
  }
  gltf.buffers.push({
    byteLength: raw.length,
    extensions: { [mesh]: { fallback: true } },
  });
  buffer.byteLength = size;
  files.set(binKey, ["application/octet-stream", Buffer.concat(chunks)]);
  for (const image of gltf.images) {
    const data = await webTexture(relative(image.uri));
    image.uri = image.uri.replace(/\.jpg$/, ".webp");
    image.mimeType = "image/webp";
    files.set(relative(image.uri), [image.mimeType, data]);
  }
  for (const texture of gltf.textures) {
    texture.extensions = { [webp]: { source: texture.source } };
    delete texture.source;
  }
  gltf.extensionsRequired = gltf.extensionsUsed = [mesh, webp];
  files.set(key, ["model/gltf+json", Buffer.from(JSON.stringify(gltf))]);
}

function webTexture(key) {
  return sharp("public/" + key)
    .webp({
      quality: key.includes("nor_gl") ? 92 : 90,
      effort: 5,
      smartSubsample: true,
    })
    .toBuffer();
}

export async function pack() {
  const files = new Map();
  for (const name of [
    "wind.ogg",
    "stream.ogg",
    "birds.ogg",
    "Welling_rivulet_in_the_woods.ogg",
    "credits.txt",
  ]) {
    const key = "audio/" + name;
    files.set(key, [
      name.endsWith(".ogg") ? "audio/ogg" : "text/plain;charset=utf-8",
      await readFile("public/" + key),
    ]);
  }
  files.set("models/fir.webp", [
    "image/webp",
    await readFile("public/models/fir.webp"),
  ]);
  for (const id of ["rock_face_01", "rock_07"])
    await model("models/" + id + "/" + id + "_1k.gltf", files);
  const sky = "materials/kloofendal_48d_partly_cloudy_puresky_2k.hdr";
  files.set(sky, [
    "image/vnd.radiance",
    panorama(await readFile("public/" + sky)),
  ]);
  const tiles = ["forest_floor", "rock_face_03"].flatMap((id) =>
    ["diff", "arm", "nor_gl"].map((kind) => id + "_" + kind + "_1k.jpg"),
  );
  for (const name of ["Color", "NormalGL", "Displacement", "Roughness"])
    tiles.push("Ice002_1K-JPG_" + name + ".jpg");
  for (const tile of tiles) {
    const key = "materials/" + tile;

    // Preserve independent X/Y normal channels on the 4:4:4 ice map.
    if (tile.endsWith("_NormalGL.jpg")) {
      files.set(key, [
        "image/jpeg",
        await sharp("public/" + key)
          .jpeg({ quality: 90, chromaSubsampling: "4:4:4", mozjpeg: true })
          .toBuffer(),
      ]);
    } else files.set(key, ["image/webp", await webTexture(key)]);
  }
  const payload = {};
  for (const [key, [type, data]] of files) {
    payload[key] = [type, data.toString("base64")];
    console.log(key, data.length);
  }
  return payload;
}
