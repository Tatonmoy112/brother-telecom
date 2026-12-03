import type { Response } from "express";

type Attachment = {
  /** A name made by the application. Never one a user supplied (docs/09-security.md §5). */
  readonly fileName: string;
  readonly contentType: string;
};

/** Starts a download: the browser saves what follows as a file and does not show it as a page. */
export const beginAttachment = (response: Response, attachment: Attachment): void => {
  response.status(200);
  response.setHeader("Content-Type", attachment.contentType);
  response.setHeader("Content-Disposition", `attachment; filename="${attachment.fileName}"`);
};

/**
 * Writes a piece of a download and waits until the connection has taken it, so a large file is
 * never held in memory for a slow reader. `false` when the reader has gone: the caller stops.
 */
export const writeChunk = async (response: Response, text: string): Promise<boolean> => {
  if (response.destroyed) {
    return false;
  }
  if (response.write(text, "utf8")) {
    return true;
  }
  return new Promise<boolean>((resolve) => {
    const settle = (isOpen: boolean) => (): void => {
      response.off("drain", onDrain);
      response.off("close", onClose);
      resolve(isOpen);
    };
    const onDrain = settle(true);
    const onClose = settle(false);
    response.once("drain", onDrain);
    response.once("close", onClose);
  });
};
