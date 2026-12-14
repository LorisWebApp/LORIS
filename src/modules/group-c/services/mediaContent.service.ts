import {
  API_BASE_URL,
  getAccessToken,
  getMaterialOrganisationHeaders,
  ApiError,
} from "./userApi";

export type MediaFormat = "MP3" | "MP4";

const MEDIA_TYPES: Record<MediaFormat, string> = {
  MP3: "audio/mpeg",
  MP4: "video/mp4",
};

/**
 * Downloads a private audio or video file through the
 * authenticated LORIS backend.
 */
export async function getMediaFile(
  materialId: string,
  format: MediaFormat,
): Promise<Blob> {
  if (!materialId.trim()) {
    throw new Error("A valid material ID is required.");
  }

  const token = await getAccessToken();

  if (!token) {
    throw new ApiError("Please sign in to access this material.", 401);
  }

  const organisationHeaders = await getMaterialOrganisationHeaders(materialId);
  let response: Response;

  try {
    response = await fetch(
      `${API_BASE_URL}/materials/${encodeURIComponent(materialId)}/file`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: MEDIA_TYPES[format],
          ...organisationHeaders,
        },
      },
    );
  } catch {
    throw new ApiError("Could not connect to the LORIS file server.", 0);
  }

  if (!response.ok) {
    let message = `Could not retrieve the media file (${response.status}).`;

    try {
      const body = await response.json();
      message = body.error || body.message || message;
    } catch {
      // Keep the default error message.
    }

    throw new ApiError(message, response.status);
  }

  const file = await response.blob();

  if (!file.size) {
    throw new Error("The media file is empty.");
  }

  return new Blob([file], {
    type: file.type || MEDIA_TYPES[format],
  });
}
