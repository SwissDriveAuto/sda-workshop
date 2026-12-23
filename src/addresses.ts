/** The own files that are linked from more than one place. */
export const MAKE_PAGE = '/make-an-object.html';
export const GUIDE = '/object-guide.md';
/** Of the code of others in the pages. */
export const LICENCES = '/licences.txt';
export const GALLERY = '/objects/';
/** The page and the files of one object. An id has only a to z, 0 to 9 and dashes. */
export const objectPage = (id: string): string => `${GALLERY}${id}/`;
/** The files that the build makes for each object, beside those of its folder. */
export const PICTURE_FILE = 'picture.png';
export const BESIDE_FILE = 'size.png';
export const zipName = (id: string): string => `${id}.zip`;

export const WORKSHOP = 'https://github.com/firepol-ai/ymyr-workshop';
export const IN_REVIEW = `${WORKSHOP}/pulls`;
/** The form of an issue that sends an object. */
export const SEND = `${WORKSHOP}/issues/new?template=new-object.yml`;
