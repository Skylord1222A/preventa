import type Database from 'better-sqlite3';

interface Migration {
  version: number;
  name: string;
  sql: string;
}

const MIGRATIONS: Migration[] = [
  {
    version: 1,
    name: 'initial_preventa_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS invoices (
        id TEXT PRIMARY KEY,
        vendor_name TEXT NOT NULL,
        invoice_number TEXT NOT NULL,
        normalized_invoice_number TEXT NOT NULL,
        amount_cents INTEGER NOT NULL,
        currency TEXT NOT NULL,
        issued_date TEXT NOT NULL,
        due_date TEXT NOT NULL,
        po_reference TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'received',
        created_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_invoices_vendor ON invoices(vendor_name);
      CREATE INDEX IF NOT EXISTS idx_invoices_norm ON invoices(normalized_invoice_number);

      CREATE TABLE IF NOT EXISTS operational_tasks (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        owner TEXT NOT NULL,
        workflow_stage TEXT NOT NULL,
        sla_due_at TEXT NOT NULL,
        requires_signoff INTEGER NOT NULL DEFAULT 0,
        signed_off_by TEXT,
        blocked_reason TEXT,
        priority TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS tech_events (
        id TEXT PRIMARY KEY,
        service_name TEXT NOT NULL,
        event_type TEXT NOT NULL,
        error_rate_pct REAL NOT NULL,
        latency_ms INTEGER NOT NULL,
        http_status INTEGER NOT NULL,
        last_config_sync_at TEXT NOT NULL,
        endpoint TEXT NOT NULL,
        summary TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS deadlines (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        domain_ref TEXT NOT NULL,
        due_at TEXT NOT NULL,
        timezone_offset TEXT NOT NULL,
        reported_timezone TEXT NOT NULL,
        expected_amount REAL,
        calculated_amount REAL,
        unit_label TEXT,
        expected_unit TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS risk_findings (
        id TEXT PRIMARY KEY,
        fingerprint TEXT NOT NULL UNIQUE,
        domain TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        base_score INTEGER NOT NULL,
        score INTEGER NOT NULL,
        severity TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        action_category TEXT NOT NULL,
        action_label TEXT NOT NULL,
        action_payload_json TEXT NOT NULL,
        source_record_type TEXT NOT NULL,
        source_record_id TEXT NOT NULL,
        correlation_key TEXT NOT NULL,
        correlated_domains_json TEXT NOT NULL,
        correlation_escalation_points INTEGER NOT NULL DEFAULT 0,
        detector_name TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        actor_decision_by TEXT,
        actor_decision_at TEXT,
        decision_reason TEXT,
        executed_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_findings_domain ON risk_findings(domain);
      CREATE INDEX IF NOT EXISTS idx_findings_status ON risk_findings(status);
      CREATE INDEX IF NOT EXISTS idx_findings_severity ON risk_findings(severity);
      CREATE INDEX IF NOT EXISTS idx_findings_corr_key ON risk_findings(correlation_key);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        finding_id TEXT,
        event_type TEXT NOT NULL,
        actor TEXT NOT NULL,
        previous_status TEXT,
        new_status TEXT,
        details_json TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (finding_id) REFERENCES risk_findings(id) ON DELETE SET NULL
      );

      CREATE INDEX IF NOT EXISTS idx_audit_finding ON audit_logs(finding_id);
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);

      CREATE TABLE IF NOT EXISTS agent_runs (
        id TEXT PRIMARY KEY,
        trigger_mode TEXT NOT NULL,
        connector_mode TEXT NOT NULL,
        items_scanned INTEGER NOT NULL,
        findings_created INTEGER NOT NULL,
        findings_updated INTEGER NOT NULL,
        correlated_escalations INTEGER NOT NULL,
        status TEXT NOT NULL,
        summary TEXT NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    name: 'investigations_auth_and_monitoring_extensions',
    sql: `
      ALTER TABLE deadlines ADD COLUMN category TEXT NOT NULL DEFAULT 'deadline';
      ALTER TABLE agent_runs ADD COLUMN retry_count INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE agent_runs ADD COLUMN error_detail TEXT;

      CREATE TABLE IF NOT EXISTS investigations (
        id TEXT PRIMARY KEY,
        finding_id TEXT NOT NULL UNIQUE,
        generation_mode TEXT NOT NULL,
        root_cause TEXT NOT NULL,
        impact_assessment TEXT NOT NULL,
        correlation_narrative TEXT NOT NULL,
        recommended_actions_json TEXT NOT NULL,
        confidence_score INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (finding_id) REFERENCES risk_findings(id) ON DELETE CASCADE
      );

      CREATE INDEX IF NOT EXISTS idx_investigations_finding ON investigations(finding_id);

      CREATE TABLE IF NOT EXISTS operator_auth (
        id TEXT PRIMARY KEY,
        operator_name TEXT NOT NULL,
        passcode_hash TEXT NOT NULL,
        passcode_salt TEXT NOT NULL,
        claimed_at TEXT NOT NULL
      );
    `,
  },
];

export function runMigrations(db: Database.Database): number[] {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `);

  const appliedRows = db
    .prepare('SELECT version FROM schema_migrations')
    .all() as Array<{ version: number }>;
  const appliedSet = new Set(appliedRows.map((row) => row.version));

  const appliedNow: number[] = [];

  for (const migration of MIGRATIONS) {
    if (appliedSet.has(migration.version)) {
      continue;
    }

    const applyTx = db.transaction(() => {
      db.exec(migration.sql);
      db.prepare(
        'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)'
      ).run(migration.version, migration.name, new Date().toISOString());
    });

    applyTx();
    appliedNow.push(migration.version);
  }

  return appliedNow;
}
