import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { Vault, decode, digest, uuid, vaultPaths } from '../src/vault.mjs';

const [mode, directory] = process.argv.slice(2);
if (!['create', 'verify'].includes(mode) || !directory) {
  console.error('Usage: node scripts/check-cloud-vault.mjs create|verify <sample vault folder>');
  process.exit(2);
}

const root = resolve(directory);
const checklist = join(root, 'plain-notes-sync-check.json');
if (mode === 'create') {
  // Require a fresh directory so this command cannot seed an existing vault.
  if (existsSync(root)) throw new Error('Choose a new sample folder.');
  mkdirSync(root);
  const vault = new Vault(root);
  try {
    vault.createFolder('Cloud storage sample');
    const attachment = vault.addFile('sample.txt', Buffer.from('Plain Notes cloud storage test fixture\n'));
    const original = vault.create({
      title: 'Cloud storage sample',
      body: 'Initial version.',
      folder: 'Cloud storage sample',
      attachments: [attachment],
    });
    const updated = vault.update(original.id, {body: 'Updated version: orchid-sync-fixture.'}, original.revision);
    writeFileSync(checklist, JSON.stringify({
      id: updated.id, current: updated.revision, previous: original.revision, attachment: attachment.hash,
    }, null, 2) + '\n', {flag: 'wx'});
    console.log('Created the sample note, attachment and two revisions.');
  } finally { vault.db.close(); }
} else {
  const {id, current, previous, attachment} = JSON.parse(readFileSync(checklist, 'utf8'));
  if (typeof id !== 'string' || !uuid.test(id) || ![current, previous, attachment].every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash))) {
    throw new Error('Invalid fixture manifest.');
  }
  if (!vaultPaths.every(path => existsSync(join(root, path)))) throw new Error('The sample vault is missing folders.');
  const note = readFileSync(join(root, 'notes', id + '.md'), 'utf8');
  const history = readFileSync(join(root, 'history', id + '.' + previous + '.md'), 'utf8');
  const file = readFileSync(join(root, 'files', attachment));
  if (digest(note) !== current || digest(history) !== previous ||
      digest(file) !== attachment || decode(history, id, '').body !== 'Initial version.') {
    throw new Error('The copied note, attachment or revision differs from the sample.');
  }
  const vault = new Vault(root);
  try {
    const found = vault.list('orchid-sync-fixture');
    if (found.length !== 1 || found[0].id !== id || !vault.listFolders().includes('Cloud storage sample')) {
      throw new Error('The restored sample could not be indexed.');
    }
    console.log('Verified note, attachment, the previous version, folder and rebuilt search index.');
  } finally { vault.db.close(); }
}
