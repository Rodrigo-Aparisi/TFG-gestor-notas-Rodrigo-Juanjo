import { ClientBase } from 'pg';
import { Inventory, readRegular } from './inventory';
import { Budget, capacity } from './budget';
import { attachmentBaseMetricKeys } from '../scripts/preflightMetrics';
import { DecisionSelection } from './decisions';
export const states = [
  'reserved',
  'pending',
  'active',
  'quarantine',
  'deletion_pending',
  'deleted',
] as const;
export const postKeys = [
  ...states.flatMap(s => ['adjuntos_' + s, 'adjuntos_bytes_' + s]),
  'adjuntos_asociaciones_personales',
  'adjuntos_asociaciones_grupo',
  'adjuntos_asociaciones_perfil',
  'adjuntos_asociaciones_invalidas',
  'adjuntos_activos_ausentes',
  'adjuntos_publicables_sin_recodificar',
  'adjuntos_diferencias_cuota',
  'adjuntos_historicos_pendientes',
  'adjuntos_filas_almacenamiento_antiguo',
  'adjuntos_reservas_vigentes',
  'adjuntos_reservas_vencidas',
  'adjuntos_trabajos_pendientes',
  'adjuntos_trabajos_arrendados',
  'adjuntos_trabajos_reintentables',
  'adjuntos_trabajos_terminados',
  'adjuntos_trabajos_sin_avance',
  'adjuntos_decisiones_aplicadas',
  'adjuntos_omitidos_borrado_en_curso',
] as const;
export const attachmentMetricKeys = [
  ...attachmentBaseMetricKeys,
  'archivos_duplicados',
  'bytes_duplicados',
  'presupuesto_configurado',
  'presupuesto_bytes',
  'capacidad_insuficiente',
  'cuarentena_decidida_objetos',
  'cuarentena_decidida_referencias',
  'cuarentena_decidida_bytes',
  'decisiones_parciales',
  'adjuntos_anomalias_sin_decidir',
  'lecturas_fallidas_sin_decidir',
] as const;
export type Count = number | 'no_medido' | 'no_aplicable_tabla_ausente';
export function attachmentMetrics(
  i: Inventory,
  b: Budget | null,
  users: number,
  groups: number,
  selection?: DecisionSelection
): Record<string, Count> {
  const m: Record<string, Count> = Object.fromEntries(attachmentMetricKeys.map(k => [k, 0]));
  const inc = (k: string, n = 1) => {
    m[k] = Number(m[k]) + n;
  };
  const scopes = new Map<string, number>(),
    seenHashes = new Set<string>();
  const targetRefs = new Map<string, typeof i.refs>();
  for (const r of i.refs) {
    const key = r.source + ':' + r.target;
    targetRefs.set(key, [...(targetRefs.get(key) || []), r]);
    if (r.relative) {
      const keyBy = {
        present: 'local_presentes',
        missing: 'local_ausentes',
        unreadable: 'local_ilegibles',
        symlink_escape: 'local_symlink_escape',
        unsafe: 'local_symlink_escape',
      };
      inc(keyBy[r.resolution]);
    }
    if (r.resolution !== 'present') {
      inc('referencias_no_resueltas');
    }
  }
  for (const refs of targetRefs.values()) {
    const ids = refs.filter(r => r.resolution === 'present').map(r => r.physicalId);
    inc('repeticiones_mismo_elemento', ids.length - new Set(ids).size);
  }
  for (const o of i.objects) {
    if (o.category === 'symlink') {
      inc('enlaces_simbolicos');
    }
    if (o.category === 'nonregular') {
      inc('entradas_no_regulares');
    }
    if (o.category === 'unreadable') {
      inc('archivos_ilegibles');
      inc('lecturas_fallidas');
    }
    if (o.changed) {
      inc('archivos_cambiados');
    }
    const usersSet = new Set(
      o.references.filter(r => r.source !== 'grupos' && r.owner).map(r => r.owner)
    );
    const groupsSet = new Set(
      o.references.filter(r => r.source === 'grupos' && r.owner).map(r => r.owner)
    );
    if (usersSet.size > 1) {
      inc('objetos_varias_cuentas');
    }
    if (groupsSet.size > 1) {
      inc('objetos_varios_grupos');
    }
    if (usersSet.size && groupsSet.size) {
      inc('objetos_ambitos_mixtos');
    }
    if (
      !o.ambiguous &&
      new Set(o.references.filter(r => r.source !== 'perfiles').map(r => r.source + ':' + r.target))
        .size > 1
    ) {
      inc('objetos_varias_notas_mismo_ambito');
    }
    if (o.category !== 'regular') {
      continue;
    }
    if (o.references.length) {
      inc('objetos_referenciados_unicos');
    }
    const roots = new Set(o.paths.map(p => p.split('/')[0]));
    const prefix = roots.size === 1 ? [...roots][0] : '';
    const kind =
      prefix === 'note-images'
        ? 'personales'
        : prefix === 'group-note-images'
          ? 'grupo'
          : prefix === 'profile-images'
            ? 'perfiles'
            : 'otros';
    inc('archivos_regulares_' + kind);
    inc('bytes_' + kind, o.bytes);
    const referenced = o.references.length ? 'referenciados' : 'sin_referencia';
    inc('archivos_' + referenced);
    inc('bytes_' + referenced, o.bytes);
    if (prefix === 'tmp') {
      inc('archivos_temporales');
      inc('bytes_temporales', o.bytes);
    }
    if (o.fingerprint) {
      if (seenHashes.has(o.fingerprint)) {
        inc('archivos_duplicados');
        inc('bytes_duplicados', o.bytes);
      }
      seenHashes.add(o.fingerprint);
    }
    const im = o.inspection;
    if (!im) {
      inc('objetos_limite_recursos');
      inc('bytes_limite_recursos', o.bytes);
      continue;
    }
    inc('objetos_' + im.category);
    inc('bytes_' + im.category, o.bytes);
    if (im.overInput) {
      inc('objetos_mayores_10mib');
    }
    if (im.overPixels) {
      inc('objetos_mayores_24mp');
    }
    if (im.overDimension) {
      inc('objetos_dimension_mayor_8192');
    }
    if (im.metadata) {
      inc('objetos_metadatos');
    }
    if (im.overOutput) {
      inc('objetos_canonicos_mayores_10mib');
    }
    inc('bytes_canonicos_previstos', im.outputBytes);
    const valid =
      !selection?.approved.has(o.physicalId) &&
      o.references.length &&
      !o.ambiguous &&
      !o.changed &&
      ['jpeg', 'png', 'webp', 'gif'].includes(im.category) &&
      !im.overInput &&
      !im.overPixels &&
      !im.overDimension &&
      !im.overOutput;
    if (valid) {
      const r = o.references[0],
        key = (r.source === 'grupos' ? 'g:' : 'u:') + r.owner;
      scopes.set(key, (scopes.get(key) || 0) + im.outputBytes);
      inc(
        r.source === 'grupos' ? 'bytes_grupo_asignables' : 'bytes_personales_asignables',
        im.outputBytes
      );
    } else {
      inc('bytes_ambiguos', o.bytes);
    }
  }
  for (const [kind, total, prefix, quota] of [
    ['cuentas', users, 'u:', 262144000],
    ['grupos', groups, 'g:', 1073741824],
  ] as const) {
    const usages = [...scopes].filter(([key]) => key.startsWith(prefix)).map(([, v]) => v);
    m[kind + '_consumo_cero'] = total - usages.filter(v => v > 0).length;
    m[kind + '_dentro_cuota'] = usages.filter(v => v > 0 && v <= quota).length;
    m[kind + '_sobre_cuota'] = usages.filter(v => v > quota).length;
  }
  m.capacidad_bytes_totales = i.totalBytes;
  m.capacidad_bytes_libres = i.freeBytes;
  m.bytes_originales_necesarios = i.objects.reduce((n, o) => n + o.bytes, 0);
  m.bytes_canonicos_necesarios = i.objects.reduce(
    (n, o) => n + (selection?.approved.has(o.physicalId) ? 0 : o.inspection?.outputBytes || 0),
    0
  );
  m.bytes_temporales_necesarios = 20971520;
  m.presupuesto_configurado = b ? 1 : 0;
  m.presupuesto_bytes = b?.maxBytes ?? 'no_medido';
  m.bytes_margen_operativo = b?.reserveBytes ?? 'no_medido';
  m.bytes_copia_mismo_dispositivo = b ? capacity(i, b, selection?.approved).backup : 'no_medido';
  m.capacidad_insuficiente = b ? (capacity(i, b, selection?.approved).fits ? 0 : 1) : 'no_medido';
  const anomalies = [
    'local_ausentes',
    'local_ilegibles',
    'local_symlink_escape',
    'enlaces_simbolicos',
    'entradas_no_regulares',
    'objetos_varias_cuentas',
    'objetos_varios_grupos',
    'objetos_ambitos_mixtos',
    'archivos_cambiados',
    'referencias_no_resueltas',
    'bytes_ambiguos',
    'objetos_animacion',
    'objetos_no_admitido',
    'objetos_corrupto',
    'objetos_mayores_10mib',
    'objetos_mayores_24mp',
    'objetos_dimension_mayor_8192',
    'objetos_canonicos_mayores_10mib',
  ];
  m.adjuntos_anomalias_sin_decidir =
    anomalies.filter(k => Number(m[k]) > 0).length +
    [...targetRefs.values()].filter(refs => refs[0].source !== 'perfiles' && refs.length > 10)
      .length;
  m.lecturas_fallidas_sin_decidir = m.lecturas_fallidas;
  if (selection) {
    const remaining = {
      ...i,
      objects: i.objects.filter(o => !selection.approved.has(o.physicalId)),
      refs: i.refs.filter(r => !selection.approved.has(r.physicalId)),
    };
    const unresolved = attachmentMetrics(remaining, b, users, groups);
    m.adjuntos_anomalias_sin_decidir = unresolved.adjuntos_anomalias_sin_decidir;
    m.lecturas_fallidas_sin_decidir = unresolved.lecturas_fallidas;
    m.cuarentena_decidida_objetos = selection.approved.size;
    m.cuarentena_decidida_referencias = selection.references.size;
    m.cuarentena_decidida_bytes = i.objects
      .filter(o => selection.approved.has(o.physicalId))
      .reduce((n, o) => n + o.bytes, 0);
    m.decisiones_parciales = [...selection.touched].filter(
      id => !selection.approved.has(id)
    ).length;
  }
  return m;
}
export async function registryMetrics(
  c: ClientBase,
  root: string,
  approved: ReadonlySet<string> = new Set(),
  guard: () => void = () => {},
  at: Date = new Date()
): Promise<Record<string, Count>> {
  const m: Record<string, Count> = Object.fromEntries(
    postKeys.map(k => [k, 'no_aplicable_tabla_ausente'])
  );
  if (!(await c.query("SELECT to_regclass('attachments') t")).rows[0].t) {
    return m;
  }
  for (const s of states) {
    const row = (
      await c.query(
        'SELECT count(*)::text n,coalesce(sum(bytes),0)::text bytes FROM attachments WHERE state=$1',
        [s]
      )
    ).rows[0];
    m['adjuntos_' + s] = Number(row.n);
    m['adjuntos_bytes_' + s] = Number(row.bytes);
  }
  for (const [key, table] of [
    ['personales', 'note_attachments'],
    ['grupo', 'group_note_attachments'],
    ['perfil', 'profile_attachments'],
  ]) {
    m['adjuntos_asociaciones_' + key] = Number(
      (await c.query('SELECT count(*) n FROM ' + table)).rows[0].n
    );
  }
  m.adjuntos_asociaciones_invalidas = Number(
    (
      await c.query(`SELECT count(*) n FROM (
    SELECT l.attachment_id FROM note_attachments l LEFT JOIN attachments a ON a.id=l.attachment_id LEFT JOIN attachment_scopes s ON s.id=a.scope_id LEFT JOIN notes n ON n.id=l.note_id
      WHERE a.id IS NULL OR a.state NOT IN ('pending','active') OR n.id IS NULL OR s.kind IS DISTINCT FROM 'personal' OR s.user_id IS DISTINCT FROM n.user_id
    UNION ALL SELECT l.attachment_id FROM group_note_attachments l LEFT JOIN attachments a ON a.id=l.attachment_id LEFT JOIN attachment_scopes s ON s.id=a.scope_id LEFT JOIN group_notes n ON n.id=l.note_id
      WHERE a.id IS NULL OR a.state NOT IN ('pending','active') OR n.id IS NULL OR s.kind IS DISTINCT FROM 'group' OR s.group_id IS DISTINCT FROM n.group_id
    UNION ALL SELECT l.attachment_id FROM profile_attachments l LEFT JOIN attachments a ON a.id=l.attachment_id LEFT JOIN attachment_scopes s ON s.id=a.scope_id
      WHERE a.id IS NULL OR a.state NOT IN ('pending','active') OR s.kind IS DISTINCT FROM 'personal' OR s.user_id IS DISTINCT FROM l.user_id) bad`)
    ).rows[0].n
  );
  m.adjuntos_publicables_sin_recodificar = Number(
    (
      await c.query(
        "SELECT count(*) n FROM attachments WHERE state='active' AND NOT canonical_ready"
      )
    ).rows[0].n
  );
  m.adjuntos_diferencias_cuota = Number(
    (
      await c.query(`SELECT count(*) n FROM attachment_scope_usage u WHERE u.bytes IS DISTINCT FROM
    (SELECT coalesce(sum(a.bytes),0) FROM attachments a WHERE a.scope_id=u.id AND a.state<>'deleted')`)
    ).rows[0].n
  );
  m.adjuntos_historicos_pendientes = Number(
    (
      await c.query(
        "SELECT count(*) n FROM attachment_legacy_refs r LEFT JOIN attachment_inventory i ON i.id=r.inventory_id WHERE i.id IS NULL OR (i.phase<>'associated' AND NOT(i.physical_id=ANY($1::text[])))",
        [[...approved]]
      )
    ).rows[0].n
  );
  m.adjuntos_decisiones_aplicadas = Number(
    (await c.query('SELECT count(*) n FROM attachment_quarantine_decisions')).rows[0].n
  );
  m.adjuntos_omitidos_borrado_en_curso = Number(
    (
      await c.query(
        "SELECT count(*) n FROM attachment_inventory WHERE skip_reason='borrado_en_curso'"
      )
    ).rows[0].n
  );
  m.adjuntos_filas_almacenamiento_antiguo = Number(
    (
      await c.query(
        "SELECT (SELECT count(*) FROM notes WHERE cardinality(images)>0)+(SELECT count(*) FROM group_notes WHERE cardinality(images)>0)+(SELECT count(*) FROM users WHERE profile_image IS NOT NULL AND profile_image<>'') AS n"
      )
    ).rows[0].n
  );
  m.adjuntos_activos_ausentes = 0;
  let cursor = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    guard();
    const active = (
      await c.query(
        "SELECT id,object_key FROM attachments WHERE state='active' AND id>$1 ORDER BY id LIMIT 128",
        [cursor]
      )
    ).rows;
    if (!active.length) {
      break;
    }
    for (const a of active) {
      guard();
      try {
        await readRegular(root, 'objects/' + a.object_key, guard);
      } catch {
        guard();
        m.adjuntos_activos_ausentes = Number(m.adjuntos_activos_ausentes) + 1;
      }
      cursor = a.id;
    }
  }
  if ((await c.query("SELECT to_regclass('attachment_reservations') t")).rows[0].t) {
    const r = (
      await c.query(
        `SELECT count(*) FILTER(WHERE state='held' AND lease_until>$1)::text vigente,
 count(*) FILTER(WHERE state IN ('held','reclaiming') AND lease_until<=$1)::text vencida FROM attachment_reservations`,
        [at]
      )
    ).rows[0];
    m.adjuntos_reservas_vigentes = Number(r.vigente);
    m.adjuntos_reservas_vencidas = Number(r.vencida);
    const j = (
      await c.query(
        `SELECT count(*) FILTER(WHERE state='pending')::text pending,
 count(*) FILTER(WHERE state='leased')::text leased,count(*) FILTER(WHERE state='retry')::text retry,
 count(*) FILTER(WHERE state='done')::text done,count(*) FILTER(WHERE state<>'done' AND updated_at<$1::timestamptz-interval '1 hour')::text stalled FROM file_deletion_jobs`,
        [at]
      )
    ).rows[0];
    for (const [key, column] of [
      ['pendientes', 'pending'],
      ['arrendados', 'leased'],
      ['reintentables', 'retry'],
      ['terminados', 'done'],
      ['sin_avance', 'stalled'],
    ]) {
      m['adjuntos_trabajos_' + key] = Number(j[column]);
    }
    m.adjuntos_diferencias_cuota = Number(
      (
        await c.query(`SELECT count(*) n FROM attachment_scope_usage u WHERE u.bytes IS DISTINCT FROM
  ((SELECT coalesce(sum(bytes),0) FROM attachments a WHERE a.scope_id=u.id AND a.state<>'deleted')+
   (SELECT coalesce(sum(logical_bytes),0) FROM attachment_reservations r WHERE r.scope_id=u.id AND r.state IN ('held','reclaiming')))`)
      ).rows[0].n
    );
  }

  return m;
}
