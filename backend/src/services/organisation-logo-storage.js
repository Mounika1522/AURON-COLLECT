import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const storageDirectory = fileURLToPath(
  new URL("../../uploads/organisation-logos/", import.meta.url),
);
const IMAGE_TYPES = new Map([
  ["image/png", ".png"],
  ["image/jpeg", ".jpg"],
  ["image/webp", ".webp"],
]);
const EXTENSION_TYPES = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".webp", "image/webp"],
]);

const organisationDirectory = (organisationId) =>
  createHash("sha256").update(organisationId).digest("hex");

const resolveStoragePath = (storageKey, organisationId) => {
  const expectedPrefix = `${organisationDirectory(organisationId)}/`;
  if (
    typeof storageKey !== "string" ||
    !storageKey.startsWith(expectedPrefix)
  ) {
    throw new Error("Logo storage reference does not belong to this organisation.");
  }

  const fileName = storageKey.slice(expectedPrefix.length);
  if (!/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(fileName)) {
    throw new Error("Logo storage reference is invalid.");
  }

  return path.join(storageDirectory, organisationDirectory(organisationId), fileName);
};

export const saveOrganisationLogo = async (
  organisationId,
  buffer,
  mimeType,
) => {
  const extension = IMAGE_TYPES.get(mimeType);
  if (!extension) {
    throw new Error("Unsupported logo image type.");
  }

  const directory = path.join(
    storageDirectory,
    organisationDirectory(organisationId),
  );
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const fileName = `${randomUUID()}${extension}`;
  const storageKey = `${organisationDirectory(organisationId)}/${fileName}`;
  await writeFile(
    path.join(directory, fileName),
    buffer,
    { flag: "wx", mode: 0o600 },
  );
  return storageKey;
};

export const readOrganisationLogo = async (storageKey, organisationId) => {
  const filePath = resolveStoragePath(storageKey, organisationId);
  const extension = path.extname(filePath);
  return {
    buffer: await readFile(filePath),
    mimeType: EXTENSION_TYPES.get(extension),
  };
};

export const removeOrganisationLogo = async (storageKey, organisationId) => {
  const filePath = resolveStoragePath(storageKey, organisationId);
  try {
    await unlink(filePath);
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }

  try {
    await rmdir(path.dirname(filePath));
  } catch (error) {
    if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error;
  }

  try {
    await rmdir(storageDirectory);
  } catch (error) {
    if (!["ENOENT", "ENOTEMPTY", "EEXIST"].includes(error.code)) throw error;
  }
};
