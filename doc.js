const content = document.getElementById('doc-content');
const githubSource = document.getElementById('github-source');
const validFilePattern = /^[A-Za-z0-9_-]+\.md$/;

marked.setOptions({
  gfm: true,
  breaks: false
});

function slugify(text) {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, '')
    .replace(/\s+/g, '-');
}

function addHeadingIds() {
  const seen = new Map();
  content.querySelectorAll('h1, h2, h3, h4, h5, h6').forEach((heading) => {
    const base = slugify(heading.textContent);
    const count = seen.get(base) || 0;
    seen.set(base, count + 1);
    heading.id = count === 0 ? base : `${base}-${count}`;
  });
}

function rewriteSpecialLinks(baseDir) {
  content.querySelectorAll('a[href]').forEach((link) => {
    const raw = link.getAttribute('href');
    if (/^(https?:|mailto:|#)/.test(raw)) {
      return;
    }
    const pathPart = raw.split('#')[0];
    if (/\.md$/i.test(pathPart)) {
      return;
    }
    link.href = `https://github.com/asizeland/soup-project/blob/main/${baseDir}${raw}`;
  });
}

async function fetchMarkdown(file) {
  const locations = [`content/${file}`, file];
  for (const location of locations) {
    const response = await fetch(location, { cache: 'no-cache' });
    if (response.ok) {
      const baseDir = location.startsWith('content/') ? 'content/' : '';
      return { markdown: await response.text(), baseDir };
    }
  }
  throw new Error('HTTP 404');
}

function scrollToHash(hash) {
  if (!hash) {
    window.scrollTo(0, 0);
    return;
  }
  const target = document.getElementById(decodeURIComponent(hash.slice(1)));
  if (target) {
    target.scrollIntoView({ behavior: 'instant', block: 'start' });
  }
}

function currentFile() {
  const file = new URLSearchParams(window.location.search).get('file') || 'README.md';
  return validFilePattern.test(file) ? file : 'README.md';
}

async function loadDoc(file, pushUrl, hash) {
  content.innerHTML = '<p>Loading document&hellip;</p>';
  try {
    const { markdown, baseDir } = await fetchMarkdown(file);
    content.innerHTML = marked.parse(markdown);
    addHeadingIds();
    rewriteSpecialLinks(baseDir);

    const firstHeading = content.querySelector('h1');
    document.title = firstHeading
      ? `${firstHeading.textContent} — SoupOS`
      : `${file} — SoupOS`;
    githubSource.href = `https://github.com/asizeland/soup-project/blob/main/${baseDir}${file}`;

    document.querySelectorAll('.doc-sidebar a').forEach((link) => {
      const active = link.dataset.file === file;
      link.classList.toggle('active', active);
      if (active) {
        link.setAttribute('aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    });

    if (pushUrl) {
      const url = `doc.html?file=${encodeURIComponent(file)}${hash || ''}`;
      history.pushState({ file }, '', url);
    }
    if (hash && document.readyState !== 'complete') {
      requestAnimationFrame(() => scrollToHash(hash));
      window.addEventListener('load', () => scrollToHash(hash), { once: true });
    } else {
      scrollToHash(hash);
    }
  } catch (error) {
    content.innerHTML = '';
    const message = document.createElement('p');
    message.textContent = `Could not load "${file}" (${error.message}).`;
    const home = document.createElement('a');
    home.href = 'index.html';
    home.textContent = 'Return to the SoupOS home page';
    content.append(message, document.createElement('br'), home);
  }
}

content.addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  const raw = link.getAttribute('href');
  if (raw.startsWith('#')) {
    event.preventDefault();
    scrollToHash(raw);
    return;
  }
  if (/^https?:|^mailto:/.test(raw)) {
    return;
  }
  const hashIndex = raw.indexOf('#');
  const pathPart = hashIndex === -1 ? raw : raw.slice(0, hashIndex);
  const hash = hashIndex === -1 ? '' : raw.slice(hashIndex);
  const file = pathPart.split('/').pop();
  if (file && /\.md$/i.test(file) && validFilePattern.test(file)) {
    event.preventDefault();
    loadDoc(file, true, hash);
  }
});

window.addEventListener('popstate', () => {
  loadDoc(currentFile(), false, window.location.hash);
});

loadDoc(currentFile(), false, window.location.hash);
