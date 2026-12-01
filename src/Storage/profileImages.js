import { randomUUID } from 'node:crypto';
import { db } from '../DB/db.connection.js';

// Vercel instances share these images through Atlas, never the function filesystem.
const collection = () => db.collection('profile_images');
const validFilename = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/;

export async function saveProfileImage(file, userId) {
  if (!file.detectedSignature || !Buffer.isBuffer(file.buffer)) {
    throw new Error('Profile image must be validated before storage.');
  }
  const filename = `${randomUUID()}.${file.detectedSignature.ext}`;
  await collection().insertOne({
    _id: filename,
    owner_id: String(userId),
    content_type: file.detectedSignature.mime,
    data: file.buffer,
    created_at: new Date(),
  });
  return `uploads/Profiles/${filename}`;
}

export async function deleteProfileImage(imagePath) {
  const filename = imagePath.split('/').at(-1);
  if (validFilename.test(filename)) await collection().deleteOne({ _id: filename });
}

export async function serveProfileImage(req, res, next) {
  if (process.env.VERCEL !== '1') return next();
  if (!validFilename.test(req.params.filename)) return res.status(404).end();
  try {
    const image = await collection().findOne({ _id: req.params.filename });
    if (!image) return res.status(404).end();
    const data = Buffer.isBuffer(image.data) ? image.data : Buffer.from(image.data.buffer);
    res.setHeader('Content-Type', image.content_type);
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    return res.send(data);
  } catch (error) { next(error); }
}
