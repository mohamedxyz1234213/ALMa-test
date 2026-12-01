import { getUserRepoByRole, userRepo } from './Users.repository.js';
import path from 'node:path';
import { deleteProfileImage, saveProfileImage } from '../../Storage/profileImages.js';
import { NotFoundException } from '../../Common/Utils/Errors/exceptions.error.js';

export const uploadProfilePicture = async (file, user) => {
  const userId = user._id || user.id;
  const normalizedPath = file.buffer
    ? await saveProfileImage(file, userId)
    : path.relative(process.cwd(), file.path).replace(/\\/g, '/');
  const targetRepo = user?.role ? getUserRepoByRole(user.role) : userRepo;

  try {
    const updated = await targetRepo.updateDocumentById(
      userId,
      {
        profileImage: normalizedPath,
        profile_image: normalizedPath
      },
      { new: true }
    );
    if (!updated) throw new NotFoundException('Account not found.');
    return updated;
  } catch (error) {
    if (file.buffer) await deleteProfileImage(normalizedPath).catch(() => {});
    throw error;
  }
};

export const updateUserName = async ({ first_name, last_name }, user) => {
  const targetRepo = user?.role ? getUserRepoByRole(user.role) : userRepo;

  return await targetRepo.updateDocumentById(
    user._id || user.id,
    {
      first_name,
      last_name
    },
    { new: true }
  );
};

export default {
  uploadProfilePicture,
  updateUserName
};
