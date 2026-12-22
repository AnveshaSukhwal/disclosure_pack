// Shows a release by its registered label, for example "KAN Live".
// Numeric versions without a label are shown as "v2.4".

let labels = {};

export function registerReleases(list) {
  labels = {};

  (Array.isArray(list) ? list : []).forEach((release) => {
    if (release && release.version && release.label) {
      labels[String(release.version)] = release.label;
    }
  });
}

export function releaseLabel(version) {
  if (version === null || version === undefined || version === '') {
    return '';
  }

  const key = String(version);

  if (labels[key]) {
    return labels[key];
  }

return /^\d/.test(key) ? `v${key}` : key.toUpperCase();
}