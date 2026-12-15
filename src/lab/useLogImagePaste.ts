import type { ClipboardEvent, DragEvent } from 'react';
import { imageFilesFrom } from '../canvas/canvasImages';
import { useLabStore } from './labStore';

type TextUpdate = (update: (current: string) => string) => void;

/** Puts `markdown` on its own line at `at`. */
function insertOnOwnLine(current: string, at: number, markdown: string): string {
  const before = current.slice(0, at);
  const after = current.slice(at);
  return `${before}${before && !before.endsWith('\n') ? '\n' : ''}${markdown}${after.startsWith('\n') ? '' : '\n'}${after}`;
}

/**
 * Paste/drop handler for a log text field: images go to the project's attachments/ and their
 * `![](…)` links land where the caret was. Text typed while saving is kept. Non-image pastes pass through.
 */
export function useLogImagePaste(updateText: TextUpdate) {
  const saveLogImage = useLabStore((state) => state.saveLogImage);

  async function insertImages(images: File[], at: number) {
    const links = (await Promise.all(images.map(saveLogImage))).filter((link): link is string => link !== null);
    if (!links.length) return;
    const markdown = links.map((link) => `![](${link})`).join('\n');
    updateText((current) => insertOnOwnLine(current, at, markdown));
  }

  return (event: ClipboardEvent<HTMLTextAreaElement> | DragEvent<HTMLTextAreaElement>, data: DataTransfer | null) => {
    const images = imageFilesFrom(data);
    if (!images.length) return;
    event.preventDefault();
    const field = event.currentTarget;
    void insertImages(images, field.selectionStart ?? field.value.length);
  };
}
