(() => {
  'use strict';

  const one = (selector, element = document) => element.querySelector(selector);
  const all = (selector, element = document) => Array.from(element.querySelectorAll(selector));
  const root = document.documentElement;

  function setIcon(element, name) {
    one('use', element).setAttribute('href', '#i-' + name);
  }

  // All main links and content are available before JavaScript runs.
  const menu = one('.menu');
  const nav = one('#nav');

  function setMenu(isOpen) {
    menu.setAttribute('aria-expanded', String(isOpen));
    menu.setAttribute('aria-label', isOpen ? 'Close navigation' : 'Open navigation');
    setIcon(menu, isOpen ? 'close' : 'menu');
    nav.classList.toggle('is-open', isOpen);
    if (isOpen) one('a', nav).focus({ preventScroll: true });
  }

  menu.addEventListener('click', () => setMenu(!nav.classList.contains('is-open')));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && nav.classList.contains('is-open')) {
      setMenu(false);
      menu.focus();
    }
  });
  document.addEventListener('click', event => {
    if (nav.classList.contains('is-open') && !menu.contains(event.target)) setMenu(false);
  });
  document.addEventListener('focusin', event => {
    if (!event.target.closest('.header-inner') && nav.classList.contains('is-open')) setMenu(false);
  });
  matchMedia('(max-width: 45rem)').addEventListener('change', () => setMenu(false));
  menu.hidden = false;
  root.classList.add('enhanced');

  const theme = one('.theme');

  function themeLabel() {
    const dark = root.dataset.theme === 'dark';
    const label = dark ? 'Switch to light theme' : 'Switch to dark theme';
    setIcon(theme, dark ? 'sun' : 'moon');
    theme.setAttribute('aria-label', label);
    theme.title = label;
    one('meta[name="theme-color"]').content = dark ? '#101c19' : '#fafbf8';
  }

  theme.addEventListener('click', () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
    try {
      localStorage.setItem('km-theme', root.dataset.theme);
    } catch {}
    themeLabel();
  });
  themeLabel();
  theme.hidden = false;

  const clock = one('.clock');
  const localTime = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Zurich',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });

  function tick() {
    const now = new Date();
    clock.dateTime = now.toISOString();
    clock.textContent = localTime.format(now);
    const [hours, minutes] = clock.textContent.split(':').map(Number);
    one('.watch .hours').setAttribute('transform', 'rotate(' + (hours * 30 + minutes * 0.5) + ' 12 12)');
    one('.watch .minutes').setAttribute('transform', 'rotate(' + minutes * 6 + ' 12 12)');
    one('.year').textContent = now.getFullYear();
    setTimeout(tick, 60200 - (Date.now() % 60000));
  }

  tick();

  // Open projects in a native dialog with a shareable URL.
  const dialog = one('.project-dialog');
  const projects = all('.project');
  const toggleProjects = one('.toggle-work');
  const extraProjects = projects.slice(3);
  const studyByHash = new Map();

  // Close direct links on this page even if the browser restored old history state.
  const session = Date.now();

  function setAllProjects(showAll) {
    extraProjects.forEach(project => {
      project.hidden = !showAll;
    });
    one('#projects-title').textContent = showAll ? 'All projects' : 'Selected work';
    toggleProjects.setAttribute('aria-expanded', String(showAll));
    one('span', toggleProjects).textContent = showAll ? 'Show selected' : 'All projects';
    setIcon(toggleProjects, showAll ? 'close' : 'grid');
  }

  function showProject(project) {
    if (project.hidden) setAllProjects(true);
    const image = one('img', project).cloneNode();
    if (image.dataset.banner) image.src = image.dataset.banner;
    image.loading = 'eager';

    const copy = document.createElement('div');
    copy.className = 'dialog-copy';
    const header = document.createElement('h2');
    header.id = 'project-title';
    header.textContent = one('h3', project).textContent;
    const content = one('.study', project).cloneNode(true);
    content.removeAttribute('id');
    content.hidden = false;
    copy.append(one('.project-meta', project).cloneNode(true), header, content);

    one('.dialog-content').replaceChildren(image, copy);
    dialog.setAttribute('aria-labelledby', header.id);
    if (!dialog.open) dialog.showModal();
    copy.scrollTop = 0;
    if (copy.scrollHeight > copy.clientHeight) {
      copy.tabIndex = 0;
      copy.setAttribute('role', 'region');
      copy.setAttribute('aria-labelledby', header.id);
    }
  }

  function syncDialog() {
    const project = studyByHash.get(location.hash);
    if (project) showProject(project);
    else if (dialog.open) dialog.close();
  }

  if (typeof dialog.showModal === 'function') {
    projects.forEach(project => {
      const link = one('.project-link', project);
      const hash = link.getAttribute('href');
      studyByHash.set(hash, project);
      one('.study', project).hidden = true;
      link.setAttribute('aria-haspopup', 'dialog');
      link.addEventListener('click', event => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
        event.preventDefault();
        if (location.hash !== hash) {
          try {
            history.pushState({ project: hash, session }, '', hash);
          } catch {}
        }
        showProject(project);
      });
    });

    // Keep bookmarks to the original Gauntlet project working.
    studyByHash.set('#gauntlet', studyByHash.get('#games'));

    one('.close').addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener('close', () => {
      if (dialog.open || !studyByHash.has(location.hash)) return;
      if (history.state?.session === session && history.state.project === location.hash) {
        history.back();
      } else {
        history.replaceState(null, '', '#work');
        one('#work').scrollIntoView({ behavior: 'instant' });
      }
    });
    window.addEventListener('popstate', syncDialog);
    window.addEventListener('hashchange', event => {
      // Jumping back to #work can clear the focus restored by the native dialog.
      const previous = studyByHash.get(new URL(event.oldURL).hash);
      if (previous && location.hash === '#work' && document.activeElement === document.body) {
        one('.project-link', previous).focus({ preventScroll: true });
      }
    });

    toggleProjects.addEventListener('click', () => {
      setAllProjects(toggleProjects.getAttribute('aria-expanded') !== 'true');
    });
    toggleProjects.hidden = false;
    setAllProjects(false);
    one('#projects').classList.add('interactive');
    syncDialog();
  }

  const roles = all('.role');
  const toggleRoles = one('.toggle-roles');

  function updateRoleButton() {
    const allOpen = roles.every(role => role.open);
    one('span', toggleRoles).textContent = allOpen ? 'Collapse all' : 'Expand all';
    setIcon(toggleRoles, allOpen ? 'close' : 'plus');
  }

  toggleRoles.addEventListener('click', () => {
    const expand = !roles.every(role => role.open);
    roles.forEach(role => {
      role.open = expand;
    });
    updateRoleButton();
  });
  roles.forEach(role => role.addEventListener('toggle', updateRoleButton));
  toggleRoles.hidden = false;
  updateRoleButton();

  const copyButton = one('.copy');
  const status = one('.copy-status');
  let noticeTimer;

  copyButton.addEventListener('click', async () => {
    const email = one('.email');
    clearTimeout(noticeTimer);
    try {
      await navigator.clipboard.writeText(email.textContent);
      setIcon(copyButton, 'check');
      status.textContent = 'Email copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents(email);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } catch {}
      if (copied) {
        selection.removeAllRanges();
        setIcon(copyButton, 'check');
        status.textContent = 'Email copied';
      } else {
        status.textContent = 'Address selected. Use Copy to save it.';
      }
    }

    noticeTimer = setTimeout(() => {
      status.textContent = '';
      setIcon(copyButton, 'copy');
    }, 3200);
  });
  copyButton.hidden = false;
})();
