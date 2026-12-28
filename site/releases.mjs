export function published(releases) {
  const versions = releases.filter(r => !r.draft && r.published_at &&
    /^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9]+(?:\.[a-zA-Z0-9]+)*)?$/.test(r.tag_name))
  if (!versions.length) throw Error('No published Redweft versions')
  return versions.sort((a, b) => b.published_at.localeCompare(a.published_at) || b.id - a.id)
}
