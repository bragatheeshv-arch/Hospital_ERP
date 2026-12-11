-- Demo default system settings (system_settings table ships empty; no seeder writes rows).
-- Platform rows: organization_id NULL. Organization rows: organization_id = 1 (Meridian Health Group).
INSERT IGNORE INTO system_settings (organization_id, setting_key, setting_value, description, created_at, updated_at) VALUES
  (NULL, 'app.name', 'Meridian Health ERP', 'Displayed application name', NOW(6), NOW(6)),
  (NULL, 'app.timezone', 'Asia/Kolkata', 'Default timezone for timestamps', NOW(6), NOW(6)),
  (NULL, 'security.password.min_length', '10', 'Minimum password length', NOW(6), NOW(6)),
  (NULL, 'security.login.max_failed_attempts', '5', 'Failed logins before lockout', NOW(6), NOW(6)),
  (NULL, 'security.login.lockout_minutes', '15', 'Lockout duration in minutes', NOW(6), NOW(6)),
  (NULL, 'session.access_token_minutes', '15', 'Access token lifetime in minutes', NOW(6), NOW(6)),
  (NULL, 'documents.max_size_mb', '20', 'Maximum uploaded document size in MB', NOW(6), NOW(6)),
  (1, 'organization.default_currency', 'INR', 'Default currency for billing', NOW(6), NOW(6)),
  (1, 'appointments.slot_minutes', '30', 'Default appointment slot length in minutes', NOW(6), NOW(6)),
  (1, 'appointments.advance_booking_days', '30', 'How far ahead appointments can be booked', NOW(6), NOW(6)),
  (1, 'billing.invoice.tax_rate_percent', '0', 'Default tax rate applied on invoices (%)', NOW(6), NOW(6)),
  (1, 'pharmacy.low_stock_threshold', '10', 'Quantity at or below which stock alerts fire', NOW(6), NOW(6)),
  (1, 'lab.report_turnaround_hours', '24', 'Target laboratory report turnaround in hours', NOW(6), NOW(6)),
  (1, 'notifications.email_enabled', 'false', 'Outbound email notifications enabled (no provider configured)', NOW(6), NOW(6));
