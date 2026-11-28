/** Upload progress. `url` is null until `done` is true. */
export interface UploadState {
  uploading: boolean;
  done: boolean;
  url: string | null;
  failure: string | null;
}
