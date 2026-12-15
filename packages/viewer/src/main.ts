import { startViewer } from './viewer';

function dataBaseFromQuery(): string {
  const name = new URLSearchParams(location.search).get('data');
  return name && /^[a-z0-9-]+$/.test(name) ? `/${name}/data/` : '/data/';
}

startViewer({ dataBase: dataBaseFromQuery() }).catch((err) => {
  console.error(err);
  const p = document.createElement('p');
  p.textContent = 'Die Zeitlinie konnte nicht geladen werden.';
  document.querySelector('main')?.prepend(p);
});
