const { randomUUID } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const bcrypt = require('bcrypt');
const { pool } = require('./dist/database');
const { getUploadsDir } = require('./dist/config/uploads');
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR42mM4ISeHFTEMLQkAkL9BAc9woTwAAAAASUVORK5CYII=',
  'base64'
);
const labels = [
  'b13-transfer',
  'b13-delete',
  'b13-leave',
  'b13-account',
  'b13-password',
  'b13-owner-exit',
  'b12-note',
  'b12-group',
  'b12-profile',
  'b12-format',
  'b12-limit',
  'b12-quota',
  'b12-expired',

  'cookies',
  'permissions',
  'headers',
  'renew',
  'denied',
  'print',
  'tabs',
  'legacy-note',
  'persist',
  'legacy-profile',
  'legacy-group',
  'logout',
];
async function seed(label) {
  const users = {};
  for (const role of ['owner', 'reader', 'stranger']) {
    const username = 'm11_' + randomUUID().replace(/-/g, '').slice(0, 16),
      email = username + '@example.test',
      password = 'Media-e2e-1A';
    const id = (
      await pool.query('INSERT INTO users(username,email,password) VALUES($1,$2,$3) RETURNING id', [
        username,
        email,
        await bcrypt.hash(password, 4),
      ])
    ).rows[0].id;
    users[role] = { id, username, email, password };
  }
  const { owner, reader } = users;
  const note = (
    await pool.query(
      "INSERT INTO notes(title,content,user_id) VALUES('Medios sintéticos',$1,$2) RETURNING id",
      [
        '<script>parent.__b7Ran=true</script><script>parent.__ran=true</script><img src="https://blocked.invalid/a" onerror="parent.__ran=true">',
        owner.id,
      ]
    )
  ).rows[0].id;
  await pool.query(
    'INSERT INTO shared_notes(note_id,owner_id,shared_with_id,can_edit,include_images) VALUES($1,$2,$3,false,true)',
    [note, owner.id, reader.id]
  );
  const group = (
    await pool.query(
      `WITH g AS (
 INSERT INTO user_groups(name,owner_id) VALUES($1,$2) RETURNING id,owner_id
), m AS (
 INSERT INTO group_members(group_id,user_id,role) SELECT id,owner_id,'owner' FROM g
) SELECT id FROM g`,
      ['Medios sintéticos', owner.id]
    )
  ).rows[0].id;
  for (const u of [reader])
    await pool.query('INSERT INTO group_members(group_id,user_id,role) VALUES($1,$2,$3)', [
      group,
      u.id,
      'member',
    ]);
  const groupNote = (
    await pool.query(
      "INSERT INTO group_notes(title,content,user_id,group_id) VALUES('Medios sintéticos','Texto',$1,$2) RETURNING id",
      [owner.id, group]
    )
  ).rows[0].id;
  const personal = (
    await pool.query(
      "INSERT INTO attachment_scopes(kind,user_id) VALUES('personal',$1) RETURNING id",
      [owner.id]
    )
  ).rows[0].id;
  const grouped = (
    await pool.query(
      "INSERT INTO attachment_scopes(kind,group_id) VALUES('group',$1) RETURNING id",
      [group]
    )
  ).rows[0].id;
  async function object(scope) {
    const id = randomUUID(),
      key = randomUUID();
    await fs.writeFile(path.join(getUploadsDir(), 'objects', key), png, { flag: 'wx' });
    await pool.query(
      `INSERT INTO attachments(id,object_key,scope_id,uploader_id,bytes,format,width,height,state,canonical_ready,created_at,updated_at)
      VALUES($1,$2,$3,$4,$5,'png',8,8,'active',true,NOW(),NOW())`,
      [id, key, scope, owner.id, png.length]
    );
    return id;
  }
  const a = await object(personal),
    g = await object(grouped);
  await pool.query('INSERT INTO note_attachments VALUES($1,$2,0)', [note, a]);
  await pool.query('INSERT INTO profile_attachments VALUES($1,$2,0)', [owner.id, a]);
  await pool.query('INSERT INTO group_note_attachments VALUES($1,$2,0)', [groupNote, g]);
  let expiredAttachment;
  if (label.startsWith('b12-'))
    await pool.query('UPDATE user_groups SET name=$1 WHERE id=$2', [label, group]);
  if (label === 'b12-quota')
    await pool.query(
      `INSERT INTO attachments(scope_id,bytes,state,created_at,updated_at)
 VALUES($1,262144000,'quarantine',NOW(),NOW())`,
      [personal]
    );
  if (label === 'b12-expired') {
    expiredAttachment = randomUUID();
    await pool.query(
      `INSERT INTO attachments(id,scope_id,uploader_id,bytes,format,width,height,state,canonical_ready,created_at,updated_at,pending_expires_at)
 VALUES($1,$2,$3,1,'png',1,1,'pending',true,NOW()-interval '25 hours',NOW(),NOW()-interval '1 hour')`,
      [expiredAttachment, personal, owner.id]
    );
  }

  return {
    ...users,
    note,
    group,
    groupNote,
    expiredAttachment,
    size: png.length,
    url: `/api/media/notes/${note}/attachments/${a}`,
    profile: `/api/media/profiles/${owner.id}/attachments/${a}`,
    groupUrl: `/api/media/group-notes/${groupNote}/attachments/${g}`,
  };
}
(async () => {
  try {
    if (process.env.DB_NAME !== 'olympus_e2e') throw new Error('base_no_sintetica');
    await fs.mkdir(path.join(getUploadsDir(), 'objects'), { recursive: true });
    for (const dir of ['note-images', 'group-note-images', 'profile-images']) {
      await fs.mkdir(path.join(getUploadsDir(), dir), { recursive: true });
      await fs.writeFile(path.join(getUploadsDir(), dir, 'denied.png'), png);
    }
    const result = {};
    for (const label of labels) result[label] = await seed(label);
    process.stdout.write(JSON.stringify(result));
  } catch {
    process.stderr.write('No se pudieron preparar los medios sintéticos\n');
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
