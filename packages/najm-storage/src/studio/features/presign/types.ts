export interface PresignModalProps {
  /** `url` is the file's ordinary address, as listings give it. */
  file: { namespace: string; filePath: string; url?: string };
  onClose: () => void;
}