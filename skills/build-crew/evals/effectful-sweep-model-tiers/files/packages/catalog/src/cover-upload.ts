/** Upload progress for a book cover. `url` is null until `done` is true. */
export interface CoverUpload {
  uploading: boolean;
  done: boolean;
  url: string | null;
  failure: string | null;
}
