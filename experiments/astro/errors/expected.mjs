// What both Astro pins must show. See ../../next/errors/expected.mjs for the other servers.
const closed = 'The harbour office is closed | Try again', tide = 'Tides | High water at 06:40';

const both = {
  'page, no scripts': [200, 'Berth 7'],
  'page, direct': [200, 'Berth 7'],
  'page, soft': ['fetch 200 /berths/7/', 'Berth 7', 'notes kept', 'focus body'],
  'missing record, no scripts': [404, 'Nothing here'],
  'missing record, direct': [404, 'Nothing here'],
  'missing record, soft': ['fetch 404 /berths/99/', 'Nothing here', 'notes kept', 'focus body'],
  // Astro has one page for all errors, so the berth list around the page goes too.
  'failed page, no scripts': [500, closed],
  'failed page, direct': [500, closed],
  'failed page, soft': ['fetch 500 /berths/12/', closed, 'notes kept', 'focus body'],
  'failed layout, no scripts': [500, closed],
  'failed layout, direct': [500, closed],
  'failed layout, soft': ['fetch 500 /yard/', closed, 'notes kept', 'focus body'],
  'unknown address, no scripts': [404, 'Nothing here'],
  'unknown address, direct': [404, 'Nothing here'],
  'unknown address, soft': ['fetch 404 /nowhere/', 'Nothing here', 'notes kept', 'focus body'],
  'retry, failed visit': [closed, 'filter lost'],
  'retry, still broken': [closed],
  'retry, repaired': ['Berth 12', 'notes kept', 'filter lost', 'history 0', 'fetch 500 /berths/12/, fetch 500 /berths/12/, fetch 200 /berths/12/'],
  'leave a failed page': ['Berth 7', closed, 'Berth 7'],
  'back after a repair': ['Berth 12', 'notes kept', 'fetch 200 /berths/12/'],
  'link after a repair': ['Berth 7', 'Berth 12'],
  'stream, no scripts': ['document 200 /tides/', 'Tides', tide],
  'stream, direct': ['document 200 /tides/', 'Tides', tide],
  // The router waits for the whole page.
  'stream, soft': ['fetch 200 /tides/', 'Start', tide, 'notes kept'],
  // The server ends the connection in the middle of the page.
  'stream fails, no scripts': ['document 200 /tides/', 'Tides', 'Tides', 'reply cut'],
  'stream fails, direct': ['document 200 /tides/', 'Tides', 'Tides', 'reply cut'],
  'stream fails, soft': ['fetch 200 /tides/, document 200 /tides/', 'Start', 'Internal server error', 'notes lost', 'reply cut'],
  'stream finds no record, no scripts': ['document 200 /tides/late/', 'Tides', 'Tides', 'reply cut'],
  'stream finds no record, direct': ['document 200 /tides/late/', 'Tides', 'Tides', 'reply cut'],
  'saved page after an error': ['500 no mark The harbour office is closed', '500 no mark The harbour office is closed', '200 MISS List a', '200 HIT List a'],
  'saved page during an error': ['200 HIT List a'],
  'record added after a 404': ['404 no mark Nothing here', '404 no mark Nothing here', '200 MISS List new'],
  // The error page uses the same root layout, so the reply has no content.
  'failed root layout, no scripts': [500, 'browser error page'],
  'failed root layout, direct': [500, 'browser error page'],
  'failed root layout, soft': ['fetch 500 /berths/7/, document 500 /berths/7/', 'browser error page', 'notes lost'],
};
export const expected = {
  // 7.3.3 saves the 404 of a page that has set a lifetime, without the content of the error page.
  baseline: { ...both, 'record added after a 404': ['404 MISS Nothing here', '404 HIT no heading', '404 HIT no heading'] },
  upgrade: both,
};
