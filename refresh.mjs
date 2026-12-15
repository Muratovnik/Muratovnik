import {mkdir, readdir, readFile, unlink, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {glass} from './glass.mjs';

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

const colors = ['#ffb341','#398ded','#40bd86','#10c0d8','#f2754b','#e7d845','#ac79df','#8f9eae'];
const projectColors = ['#4997e3','#f5ae56','#47b89d','#c487de','#ec6c70','#59b9da','#aec85a','#ed9aca'];
const rank = (a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name);
function percent(fraction, digits) {
  const value = (100 * fraction).toFixed(digits);
  return (Number(value) ? value : '&lt;' + 10 ** -digits) + '%';
}

export function languageShares(tables) {
  const totals = new Map();
  for (const table of tables.values()) {
    for (const [name, bytes] of Object.entries(table)) {
      if (count(bytes)) totals.set(name, (totals.get(name) || 0) + bytes);
    }
  }
  if (!totals.size) throw new Error('No language data');
  const ranked = [...totals].map(([name, bytes]) => ({name, bytes})).sort(rank);
  const sum = rows => rows.reduce((total, row) => total + row.bytes, 0);
  const all = sum(ranked);
  const groups = ranked.slice(0, 7).map(row => [row]);
  if (ranked.length > groups.length) groups.push(ranked.slice(groups.length));
  const projects = new Map();
  return groups.map((group, i) => {
    const name = i === 7 ? 'Other' : group[0].name;
    const total = sum(group);
    const members = group.map(row => row.name);
    const details = [];
    for (const [repo, table] of tables) {
      const bytes = members.reduce((n, key) => n + (table[key] ?? 0), 0);
      if (bytes) details.push({name:repo, bytes, fraction:bytes / total});
    }
    for (const row of details.sort(rank)) {
      if (!projects.has(row.name)) projects.set(row.name, projects.size);
      const index = projects.get(row.name);
      row.key = 'key-' + (index + 1) + '.svg';
      row.color = projectColors[index] ?? 'hsl(' + Math.round(index * 137.5 % 360) + ',60%,60%)';
    }
    const slug = name.toLowerCase().replaceAll('#', '-sharp').replaceAll('+', '-plus')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return {name, members, fraction:total / all, details, color:colors[i], anchor:'lang-' + slug};
  });
}

export async function legend(languages) {
  const {languageIds, iconDefinitions} = await get(iconTheme + 'dist/material-icons.json');
  const license = await get(iconTheme + 'LICENSE', true);
  if (!license.includes('Copyright') || !license.includes('Permission is hereby granted')) {
    throw new Error('Missing Material Icon Theme license');
  }
  const aliases = new Map([['Shell', 'shellscript'], ['Batchfile', 'bat']]);
  return Promise.all(languages.map(async ({name:language}) => {
    if (language === 'Other') {
      return '<path d="M17 24h.1m6.9 0h.1m6.9 0h.1" stroke="#8f9eae" stroke-width="4" stroke-linecap="round"/>';
    }
    const key = aliases.get(language) ?? language.toLowerCase().replaceAll('#', 'sharp')
      .replaceAll('+', 'p').replaceAll(' ', '');
    const icon = languageIds[key] ?? key;
    const file = iconDefinitions[icon]?.iconPath ?? iconDefinitions.file.iconPath;
    const name = file.split('/').pop();
    if (!/^[\w.-]+\.svg$/.test(name)) throw new Error('Invalid language icon');
    const src = iconTheme + 'icons/' + name;
    const svg = await get(src, true);
    if (!svg.includes('<svg') || !svg.includes('</svg>')) throw new Error('Missing ' + name);
    return '<metadata>Icon from ' + src + '\n' + escapeText(license) + '</metadata>\n' +
      '<image width="28" height="28" x="10" y="10" href="data:image/svg+xml;base64,' +
      Buffer.from(svg).toString('base64') + '"/>';
  }));
}

function badge(row, label, icon) {
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">',
    '<title>' + label + '</title>',
    `<style>
      text { fill:#353e49 }
      @media (prefers-color-scheme:dark) { text { fill:#e6edf3 } }
      @media (max-width:90px) {
        image,path { transform:translateX(-4px) }
        text { font-size:14px; transform:translateX(-9px) }
      }
      @media (max-width:73px) {
        image,path { transform:translate(-5px,-10px) }
        text { font-size:13px; transform:translate(-24px,13px); text-anchor:middle }
        rect { width:2px; transform:translateY(-10px) }
      }
      @media (max-width:40px) {
        image,path { transform:translate(-3px,-7px) scale(.85) }
        text { font-size:11px; transform:translate(-26px,12px) }
      }
    </style>`,
    '<rect y="14" width="3" height="20" fill="' + row.color + '"/>',
    icon,
    '<text x="43" y="30" font-size="16" font-family="Arial, sans-serif" font-weight="600">' +
      percent(row.fraction, 0) + '</text>',
    '</svg>', ''
  ].join('\n');
}

export async function collectRepositories() {
  const repos = await pages('/users/' + user + '/repos?type=owner');
  const tables = new Map();
  const assets = new Set();
  let downloads = 0;
  for (const repo of repos) {
    if (repo.fork || repo.private || repo.archived || repo.owner.login !== user ||
        repo.name.toLowerCase() === user.toLowerCase()) continue;
    const path = '/repos/' + user + '/' + encodeURIComponent(repo.name);
    tables.set(repo.name, await get(github + path + '/languages'));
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
  return {languages:languageShares(tables), downloads, repositories:tables.size};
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

function reportSection(row, chart) {
  const title = row.name === 'Other' ? 'Other languages' : escapeText(row.name);
  const links = row.details.map(repo =>
    `<img src="./assets/${repo.key}" alt=""> <a href="https://github.com/${user}/${repo.name}">${repo.name}</a>` +
    ` &nbsp; <strong>${percent(repo.fraction, 1)}</strong>`);
  return [
    `<a name="${row.anchor}"></a>`, '',
    `## ${title}`, '',
    `<p><a href="https://github.com/${user}">← All languages</a> &emsp; ${percent(row.fraction, 2)}&nbsp;of&nbsp;all&nbsp;code</p>`, '',
    ...(row.name === 'Other' ? [row.members.map(escapeText).join(', '), ''] : []),
    `<p><img align="left" width="24%" height="${Math.max(124, links.length * 26)}" src="./assets/${chart}" alt="${title} by repository">`,
    links.join('<br>\n') + '<br clear="all"></p>', ''
  ].join('\n');
}

export function render(source, repos, store, prs, icons) {
  const begin = '<!-- profile:begin -->';
  const end = '<!-- profile:end -->';
  if (source.split(begin).length !== 2 || source.split(end).length !== 2 ||
      source.indexOf(end) < source.indexOf(begin)) throw new Error('Check README markers');
  const stats = '<strong>' + format(repos.downloads + store) +
    '</strong>&nbsp;package&nbsp;downloads&emsp; <a href="https://github.com/search?type=pullrequests&amp;q=' +
    query + '"><strong>' + format(prs.total) + '</strong>&nbsp;merged&nbsp;PRs</a>' +
    (prs.repositories ? '&nbsp;in&nbsp;<strong>' + prs.repositories + '</strong>&nbsp;repositories' : '');
  const caption = 'Code by language in public repositories, measured in bytes';
  const assets = new Map();
  const report = [
    '# Code by language', '',
    'The area of each colour in the profile logo shows a language’s share of code by byte count. ' +
    'Each chart below splits that language across public repositories. ' +
    'Forks, archived repositories and this profile are excluded.', ''
  ];
  const entries = repos.languages.map((row, i) => {
    const label = escapeText(row.name) + ' · ' + percent(row.fraction, 2);
    const filename = 'language-' + (i + 1) + '.svg';
    const chart = 'projects-' + (i + 1) + '.svg';
    assets.set(filename, badge(row, label, icons[i]));
    assets.set(chart, glass(row.details, escapeText(row.name) + ' by repository'));
    for (const repo of row.details) {
      assets.set(repo.key, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10">' +
        `<rect width="10" height="10" fill="${repo.color}"/></svg>\n`);
    }
    report.push(reportSection(row, chart));
    return `<a href="./languages.md#${row.anchor}"><img src="./assets/${filename}" width="15%" height="48" alt="${label}" title="${label}" align="middle"></a>`;
  });
  assets.set('languages.svg', glass(repos.languages, caption));
  const section = [
    begin,
    `<p><a href="./languages.md"><img align="left" width="27%" height="139" src="./assets/languages.svg" alt="${caption}" title="${caption}"></a>`,
    `<strong>Code&nbsp;by&nbsp;language</strong> &ensp; ${repos.repositories}&nbsp;repositories<br>`,
    entries.slice(0, 4).join('') + (entries.length > 4 ? '<br>\n' + entries.slice(4).join('') : ''),
    '<br clear="all"></p>', '',
    '<p>' + stats + '&emsp; <a href="mailto:el.muratovnik@gmail.com">Email</a></p>', end
  ].join('\n');
  return {
    readme:source.slice(0,source.indexOf(begin)) + section + source.slice(source.indexOf(end)+end.length),
    report:report.join('\n'), assets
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
  const folder = new URL('assets/', target);
  await mkdir(folder, {recursive:true});
  for (const [filename, image] of result.assets) await writeFile(new URL(filename, folder), image);
  for (const filename of await readdir(folder)) {
    if (/^(language|projects|key)-\d+\.svg$/.test(filename) && !result.assets.has(filename)) {
      await unlink(new URL(filename, folder));
    }
  }
  await writeFile(new URL('languages.md', target), result.report);
  await writeFile(target, result.readme);
}
