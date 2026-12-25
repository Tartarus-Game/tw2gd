const marker = '{{TW2GD_BUILD_VERSION}}';
const versionPattern = /^\d{10}$/;

type BuildEnvironment = Record<string, string | undefined>;

/** Format an instant as timestamp in an explicit IANA time zone. */
function formatBuildVersion(date: Date, timeZone = 'Asia/Shanghai'): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values: Record<string, string> = {};
  for (const part of parts) values[part.type] = part.value;
  const version = ['year', 'month', 'day', 'hour', 'minute'].map(key => values[key]).join('');
  if (!versionPattern.test(version)) throw Error('Unable to format a 10-digit build version');
  return version;
}

/** Resolve the build timestamp, with an optional reproducible-build override. */
function resolveBuildVersion(environment: BuildEnvironment = process.env): string {
  const version = environment.TW2GD_BUILD_VERSION || formatBuildVersion(
    new Date(),
    environment.TW2GD_BUILD_TIMEZONE || 'Asia/Shanghai',
  );
  if (!versionPattern.test(version))
    throw Error('Build version must be a 10-digit timestamp value');
  return version;
}

/** Embed the version in static HTML so the page needs no version API request. */
function injectBuildVersion(html: string, version: string): string {
  if (!versionPattern.test(version))
    throw Error('Build version must be a 10-digit timestamp value');
  if (!html.includes(marker)) throw Error('Missing TW2GD build-version marker in web/index.html');
  return html.replaceAll(marker, version);
}

export {formatBuildVersion, resolveBuildVersion, injectBuildVersion};
