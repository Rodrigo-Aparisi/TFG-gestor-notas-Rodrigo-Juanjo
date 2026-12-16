// PNG pequeños y válidos para las subidas (8x8, 16x16 y 12x12 de un color)
const PNG = {
  rojo: 'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mM4ISeHFTEMLQkAkL9BAc9woTwAAAAASUVORK5CYII=',
  azul: 'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR42mOQkztBEmIY1TCqYfhqAACQUwQQlNl6vgAAAABJRU5ErkJggg==',
  verde:
    'iVBORw0KGgoAAAANSUhEUgAAAAwAAAAMCAIAAADZF8uwAAAAE0lEQVR42mOQWyBHEDGMKhqMigBYgXvByUDNLgAAAABJRU5ErkJggg==',
};

export type Color = keyof typeof PNG;

export const png = (color: Color) => ({
  name: `${color}.png`,
  mimeType: 'image/png',
  buffer: Buffer.from(PNG[color], 'base64'),
});
