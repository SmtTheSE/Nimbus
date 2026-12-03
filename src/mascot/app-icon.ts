/**
 * Turns the active bot's customized mascot into the app's Dock / taskbar icon and menu bar / tray icon.
 *
 * The mascot is drawn by CloudMascotAvatar as an inline SVG that uses theme CSS variables and
 * animation classes. To use it as an image we clone it, replace every var(...) with the value the
 * page resolves, drop the classes, and paint it onto a canvas.
 */
import { resolveVars } from './css-vars';

/** A standalone SVG string for the given rendered mascot <svg>. */
export function standaloneSvg(svg: SVGSVGElement, size: number): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const originals = [svg, ...svg.querySelectorAll('*')];
  const copies = [clone, ...clone.querySelectorAll('*')];
  copies.forEach((node, i) => {
    const style = getComputedStyle(originals[i] as Element);
    const lookup = (name: string) => style.getPropertyValue(name);
    for (const attr of [...node.attributes]) {
      if (attr.value.includes('var(')) node.setAttribute(attr.name, resolveVars(attr.value, lookup));
    }
    node.removeAttribute('class');
    node.removeAttribute('style');
  });
  clone.setAttribute('width', String(size));
  clone.setAttribute('height', String(size));
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return new XMLSerializer().serializeToString(clone);
}

function loadSvg(svg: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('mascot image did not load'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  return [c, g];
}

export interface AppIconImages {
  /** 1024px app icon: the mascot on the same soft sky tile as build/icon.svg. */
  dock: string;
  /** 64px mascot alone, for the menu bar / tray (main scales it per platform). */
  tray: string;
}

export async function renderAppIcons(svg: SVGSVGElement): Promise<AppIconImages> {
  const img = await loadSvg(standaloneSvg(svg, 1024));

  const [dock, d] = canvas(1024);
  d.save();
  d.shadowColor = 'rgba(15, 23, 42, 0.18)';
  d.shadowBlur = 28;
  d.shadowOffsetY = 12;
  const tile = d.createLinearGradient(0, 100, 0, 924);
  tile.addColorStop(0, '#f0f9ff');
  tile.addColorStop(1, '#dbeafe');
  d.fillStyle = tile;
  d.beginPath();
  d.roundRect(100, 100, 824, 824, 185);
  d.fill();
  d.restore();
  // The mascot's viewBox is 120 units with the body around 13..107 x 18..90; fill most of the tile.
  d.drawImage(img, 152, 128, 720, 720);

  const [tray, t] = canvas(64);
  // Crop to the body (x 11..109, y 4..102 in the 120 viewBox) so it fills the menu bar slot.
  t.drawImage(img, (11 / 120) * 1024, (4 / 120) * 1024, (98 / 120) * 1024, (98 / 120) * 1024, 0, 0, 64, 64);

  return { dock: dock.toDataURL('image/png'), tray: tray.toDataURL('image/png') };
}
