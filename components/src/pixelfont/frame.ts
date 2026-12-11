/**
 * Pixel components draw in frame coordinates (M8.4j): the 480x270 art grid covers the whole
 * frame, but a layer's root sits at its region's box, inside the title-safe area. This returns
 * a container shifted back to the frame's top-left, so art pixel (0, 0) is the frame's corner.
 */
export function fullFrame(root: HTMLElement): HTMLElement {
  const frame = document.createElement("div");
  frame.style.position = "absolute";
  frame.style.left = `${-(Number.parseFloat(root.style.left) || 0)}px`;
  frame.style.top = `${-(Number.parseFloat(root.style.top) || 0)}px`;
  frame.style.width = "0";
  frame.style.height = "0";
  frame.style.overflow = "visible";
  root.style.overflow = "visible";
  root.append(frame);
  return frame;
}
