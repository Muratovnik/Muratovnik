import {readFile, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

const user = 'Muratovnik';
const github = 'https://api.github.com';
const catalog = 'https://thunderstore.io/c/valheim/api/v1/package/';
const iconTheme = 'https://cdn.jsdelivr.net/npm/material-icon-theme@5.29.0/';
const format = value => value.toLocaleString('en-US');
const escapeText = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
function count(n) {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid counter');
  return n;
}

async function get(url, asText = false) {
  const headers = {'User-Agent': user + '-profile', 'Accept-Language': 'en-US'};
  if (new URL(url).origin === github && process.env.GITHUB_ACTIONS === 'true' && process.env.GH_TOKEN) {
    headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
  }
  const response = await fetch(url, {headers, signal: AbortSignal.timeout(60000)});
  if (!response.ok) throw new Error(new URL(url).pathname + ' returned ' + response.status);
  return asText ? response.text() : response.json();
}

async function pages(path) {
  const items = [];
  for (let page = 1; ; page++) {
    const url = new URL(path, github);
    url.searchParams.set('per_page', '100');
    url.searchParams.set('page', page);
    const batch = await get(url);
    if (!Array.isArray(batch)) throw new Error('Invalid list for ' + path);
    items.push(...batch);
    if (batch.length < 100) return items;
  }
}

export function languageShares(tables) {
  const totals = new Map();
  for (const table of tables) {
    for (const [name, bytes] of Object.entries(table)) {
      if (count(bytes)) totals.set(name, (totals.get(name) || 0) + bytes);
    }
  }
  if (!totals.size) throw new Error('No language data');
  const ranked = [...totals].sort(([a,x],[b,y]) => y - x || a.localeCompare(b));
  const sum = rows => rows.reduce((total, [,bytes]) => total + bytes, 0);
  const all = sum(ranked);
  const groups = ranked.slice(0, 7);
  if (ranked.length > groups.length) groups.push(['Other', sum(ranked.slice(groups.length))]);
  return groups.map(([name,bytes]) => ({name, fraction:bytes / all}));
}

export async function legend(languages) {
  const {languageIds, iconDefinitions} = await get(iconTheme + 'dist/material-icons.json');
  const license = await get(iconTheme + 'LICENSE', true);
  if (!license.includes('Copyright') || !license.includes('Permission is hereby granted')) {
    throw new Error('Missing Material Icon Theme license');
  }
  const aliases = new Map([['Shell', 'shellscript'], ['Batchfile', 'bat']]);
  return Promise.all(languages.map(async ({name:language, fraction}, index) => {
    const percent = fraction < 0.005 ? '&lt;1%' : Math.round(100*fraction) + '%';
    if (language === 'Other') return {html:'Other&nbsp;' + percent};
    const key = aliases.get(language) ?? language.toLowerCase().replaceAll('#', 'sharp')
      .replaceAll('+', 'p').replaceAll(' ', '');
    const icon = languageIds[key] ?? key;
    const file = iconDefinitions[icon]?.iconPath ?? iconDefinitions.file.iconPath;
    const name = file.split('/').pop();
    if (!/^[\w.-]+\.svg$/.test(name)) throw new Error('Invalid language icon');
    const src = iconTheme + 'icons/' + name;
    const svg = await get(src, true);
    if (!svg.includes('<svg') || !svg.includes('</svg>')) throw new Error('Missing ' + name);
    const label = escapeText(language) + ' · ' + (fraction*100).toFixed(2) + '%';
    const width = fraction >= 0.995 ? 74 : fraction >= 0.095 || fraction < 0.005 ? 64 : 55;
    const filename = 'language-' + (index + 1) + '.svg';
    // Keep each percentage and its icon together when GitHub wraps the line.
    const image = [
      '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="30">',
      '<title>' + label + '</title>',
      '<metadata>Icon from ' + src + '\n' + escapeText(license) + '</metadata>',
      '<style>text { fill:#353e49 } @media (prefers-color-scheme:dark) { text { fill:#e6edf3 } }</style>',
      '<image width="26" height="26" y="2" href="data:image/svg+xml;base64,' +
        Buffer.from(svg).toString('base64') + '"/>',
      '<text x="30" y="20" font-size="15" font-family="Arial, sans-serif">' + percent + '</text>',
      '</svg>', ''
    ].join('\n');
    return {image, filename, html:'<img src="./' + filename + '" alt="' + label +
      '" title="' + label + '" align="middle">'};
  }));
}

export async function collectRepositories() {
  const repos = await pages('/users/' + user + '/repos?type=owner');
  const tables = [];
  const assets = new Set();
  let downloads = 0;
  for (const repo of repos) {
    if (repo.fork || repo.private || repo.archived || repo.owner.login !== user ||
        repo.name.toLowerCase() === user.toLowerCase()) continue;
    const path = '/repos/' + user + '/' + encodeURIComponent(repo.name);
    tables.push(await get(github + path + '/languages'));
    for (const release of await pages(path + '/releases')) {
      if (release.draft || release.prerelease) continue;
      const files = release.assets.length >= 30
        ? await pages(path + '/releases/' + release.id + '/assets') : release.assets;
      for (const file of files) {
        if (file.state !== 'uploaded' || !/\.(zip|tar\.gz|whl|exe|pyz)$/i.test(file.name)) continue;
        if (assets.has(file.id)) throw new Error('Duplicate release asset');
        assets.add(file.id);
        downloads += count(file.download_count);
      }
    }
  }
  if (!assets.size) throw new Error('No release packages');
  return {languages:languageShares(tables), downloads, repositories:tables.length};
}

export function thunderstoreDownloads(feed) {
  const matches = feed.filter(pkg => pkg.full_name === user + '-Tolmach' && pkg.owner === user);
  if (matches.length !== 1) throw new Error('Expected one Thunderstore package');
  const versions = matches[0].versions;
  if (!versions.length || new Set(versions.map(v => v.version_number)).size !== versions.length) {
    throw new Error('Missing or duplicate package versions');
  }
  return versions.reduce((sum, v) => sum + count(v.downloads), 0);
}

function strip(languages) {
  const colors = new Map([
    ['Python','#3977a9'], ['TypeScript','#339acd'], ['Vue','#42b883'], ['Go','#00b9c9'],
    ['Rust','#e87349'], ['JavaScript','#e9b51b'], ['C#','#7661b7'], ['Other','#8d99a6']
  ]);
  const palette = ['#b472bc','#ba6047','#648be2','#c09229','#479888','#8989a9','#3896a1'];
  let x = 0;
  const bars = languages.map(({name,fraction}, i) => {
    const width = fraction * 100;
    const rect = '<rect x="' + x.toFixed(5) + '%" width="' + width.toFixed(5) +
      '%" height="100%" fill="' + (colors.get(name) ?? palette[i]) + '"/>';
    x += width;
    return rect;
  });
  return ['<svg xmlns="http://www.w3.org/2000/svg" width="800" height="12" viewBox="0 0 800 12">',
    '<title>Share of code by language in public repositories, in bytes</title>', ...bars, '</svg>', ''].join('\n');
}

const query = encodeURIComponent('author:' + user + ' is:pr is:public is:merged');
export async function mergedPRs() {
  const repos = new Set();
  const ids = new Set();
  for (let page=1; page<=10; page++) {
    const data = await get(github + '/search/issues?per_page=100&page=' + page + '&q=' + query);
    if (data.incomplete_results !== false) throw new Error('Incomplete pull request search');
    const total = count(data.total_count);
    if (total > 1000) return {total};
    for (const pr of data.items) {
      if (!pr.repository_url || !pr.id || ids.has(pr.id)) throw new Error('Invalid pull request');
      ids.add(pr.id);
      repos.add(pr.repository_url);
    }
    if (ids.size === total) return {total, repositories:repos.size};
    if (data.items.length < 100) break;
  }
  throw new Error('Pull request total changed, retry');
}

export function render(source, repos, store, prs, icons) {
  const begin = '<!-- profile:begin -->';
  const end = '<!-- profile:end -->';
  if (source.split(begin).length !== 2 || source.split(end).length !== 2 ||
      source.indexOf(end) < source.indexOf(begin)) throw new Error('Check README markers');
  const breakdown = 'GitHub Releases ' + format(repos.downloads) + ' · Thunderstore ' + format(store);
  const stats = '<strong title="' + breakdown + '">' + format(repos.downloads + store) +
    '</strong>&nbsp;package&nbsp;downloads&emsp; <a href="https://github.com/search?type=pullrequests&amp;q=' +
    query + '"><strong>' + format(prs.total) + '</strong>&nbsp;merged&nbsp;PRs</a>' +
    (prs.repositories ? ' across <strong>' + prs.repositories + '</strong>&nbsp;repositories' : '');
  const caption = 'Code by language in ' + repos.repositories + ' public repositories, measured in bytes';
  const summary = repos.languages.map(({name,fraction}) =>
    escapeText(name) + ' ' + (fraction*100).toFixed(1) + '%').join(', ');
  const section = [begin, '<p>' + stats + '</p>', '',
    '<p><img width="100%" src="./languages.svg" alt="' + caption + ' · ' +
      summary + '" title="' + caption + '"><br>',
    icons.map(icon => icon.html).join('&ensp; ') + '</p>', end].join('\n');
  return {
    readme:source.slice(0,source.indexOf(begin)) + section + source.slice(source.indexOf(end)+end.length),
    image:strip(repos.languages), icons:icons.filter(icon=>icon.filename)
  };
}

export async function build(source) {
  const repos = await collectRepositories();
  const prs = await mergedPRs();
  const store = thunderstoreDownloads(await get(catalog));
  const icons = await legend(repos.languages);
  return render(source, repos, store, prs, icons);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const target = new URL('README.md',import.meta.url);
  const result = await build(await readFile(target,'utf8'));
  for (const {filename,image} of result.icons) await writeFile(new URL(filename,target),image);
  await writeFile(new URL('languages.svg',import.meta.url), result.image);
  await writeFile(target, result.readme);
}
