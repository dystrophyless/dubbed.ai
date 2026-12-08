import { PROFILE_PHOTO_MIME, PROFILE_PHOTO_SIZE } from "../../services/rules/profile";

export async function cropProfilePhoto(file: File): Promise<Blob> {
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = PROFILE_PHOTO_SIZE;
    canvas.height = PROFILE_PHOTO_SIZE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Profile photo canvas unavailable.");

    const side = Math.min(image.width, image.height);
    const left = (image.width - side) / 2;
    const top = (image.height - side) / 2;
    context.drawImage(image, left, top, side, side, 0, 0, canvas.width, canvas.height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob?.type === PROFILE_PHOTO_MIME && blob.size > 0) resolve(blob);
        else reject(new Error("Could not encode profile photo as WebP."));
      }, PROFILE_PHOTO_MIME);
    });
  } finally {
    image.close();
  }
}
