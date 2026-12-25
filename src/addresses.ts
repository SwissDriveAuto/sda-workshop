/** The own files that are linked from more than one place. */
export const START_PAGE = '/index.html';
export const MAKE_PAGE = '/make-an-object.html';
export const GUIDE = '/object-guide.md';
export const LLMS = '/llms.txt';
/** Of the code of others in the pages. */
export const LICENCES = '/licences.txt';
/** Only there when the accounts are switched on. */
export const ACCOUNT_PAGE = '/account.html';
/** Where a game sends a person who wants to connect it, and the file of this page. Only there when games may be connected. */
export const CONNECT = '/connect';
export const CONNECT_PAGE = '/connect.html';
/** Only there when the uploads are switched on. */
export const UPLOADS_PAGE = '/my-objects.html';
/** For the moderators, with the uploads. Everybody can open it, and only a moderator sees something there. */
export const REVIEW_PAGE = '/review.html';
/** For the maintainers, in the same way. */
export const REPORTS_PAGE = '/reports.html';
/** An approved object of an account, with the uploads: `#<id>`. */
export const SHARED_PAGE = '/shared-object.html';
export const GALLERY = '/objects/';
/** The wishes and the objects to improve. */
export const NEEDS_PAGE = '/needs-work.html';
/** The page and the files of one object. An id has only a to z, 0 to 9 and dashes. */
export const objectPage = (id: string): string => `${GALLERY}${id}/`;
/** The files that the build makes for each object, beside those of its folder. */
export const PICTURE_FILE = 'picture.png';
export const BESIDE_FILE = 'size.png';
export const zipName = (id: string): string => `${id}.zip`;

export const WORKSHOP = 'https://github.com/SwissDriveAuto/sda-workshop';
/** What is planned, and how an object gets into the map. */
export const BOARD = 'https://github.com/orgs/SwissDriveAuto/projects/2';
export const WORKFLOW = `${WORKSHOP}/blob/main/docs/WORKFLOW.md`;
export const ENGINE = 'https://github.com/SwissDriveAuto/swiss-drive-auto';
export const IN_REVIEW = `${WORKSHOP}/pulls`;
/** The form of an issue that sends an object. */
export const SEND = `${WORKSHOP}/issues/new?template=new-object.yml`;
/** The labels of the issues on the page "Needs work". The forms set them. */
export const NEED_LABELS = ['wish', 'improve'] as const;
export type Need = (typeof NEED_LABELS)[number];
/** An issue is on the page only with this label too. A maintainer sets it after a look at the text, never a form. */
export const SHOWN_LABEL = 'shown';
export const WISH_FORM = `${WORKSHOP}/issues/new?template=wish.yml`;
/** With the id of an object, the form starts with it. */
export const needsWorkForm = (id?: string): string => `${WORKSHOP}/issues/new?template=needs-work.yml${id ? `&what=${id}` : ''}`;
/** On GitHub: all open ones, also those that nobody has looked at yet. */
export const NEEDS_ON_GITHUB = `${WORKSHOP}/issues?q=${encodeURIComponent(`is:issue is:open label:${NEED_LABELS.join(',')}`)}`;
