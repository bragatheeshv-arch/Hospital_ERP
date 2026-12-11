-- Demo data expansion: pharmacy, suppliers, purchase orders, stock transfers.
-- Run: mysql -uroot -proot medical_erp < scripts/demo-pharmacy-extra.sql
-- All rows are fictional demo data for the local dev database.

-- 1) Ten new medicines -------------------------------------------------------
INSERT INTO medicines (organization_id, name, generic_name, category, manufacturer, form, strength, reorder_level, active, created_at, updated_at) VALUES
(1, 'Levothyroxine', 'Levothyroxine sodium', 'Endocrine', 'ThyroMed Labs', 'Tablet', '50mcg', 40, 1, NOW(), NOW()),
(1, 'Pantoprazole', 'Pantoprazole', 'Gastrointestinal', 'NovaBridge Pharmaceuticals', 'Tablet', '40mg', 60, 1, NOW(), NOW()),
(1, 'Clopidogrel', 'Clopidogrel', 'Cardiovascular', 'CardioGen', 'Tablet', '75mg', 50, 1, NOW(), NOW()),
(1, 'Furosemide', 'Furosemide', 'Cardiovascular', 'SummitCare Distribution', 'Tablet', '40mg', 45, 1, NOW(), NOW()),
(1, 'Sitagliptin', 'Sitagliptin', 'Endocrine', 'GlucoPharm', 'Tablet', '50mg', 35, 1, NOW(), NOW()),
(1, 'Montelukast', 'Montelukast sodium', 'Respiratory', 'AirCure', 'Tablet', '10mg', 40, 1, NOW(), NOW()),
(1, 'Loratadine', 'Loratadine', 'Allergy', 'WellSource Medical Supply', 'Tablet', '10mg', 70, 1, NOW(), NOW()),
(1, 'Diclofenac Gel', 'Diclofenac diethylamine', 'Topical', 'MediCore Distributors', 'Gel', '1% 30g', 30, 1, NOW(), NOW()),
(1, 'Betamethasone Cream', 'Betamethasone valerate', 'Topical', 'DermaLab', 'Cream', '0.1% 15g', 25, 1, NOW(), NOW()),
(1, 'Oral Rehydration Salts', 'ORS electrolytes', 'Fluids', 'WellSource Medical Supply', 'Sachet', '21.8g', 100, 1, NOW(), NOW());

-- 2) Batches for the new medicines (BR-NORTH=1, BR-EAST=2) + extra top-up
--    batches for existing medicines. Includes 1 low-stock and 1 near-expiry.
INSERT INTO medicine_batches (organization_id, medicine_id, branch_id, batch_number, expiry_date, purchase_price, selling_price, quantity_on_hand, created_at, updated_at)
SELECT 1, m.id, x.branch_id, x.batch_number, DATE_ADD(CURDATE(), INTERVAL x.expiry_days DAY), x.purchase_price, x.selling_price, x.qty, NOW(), NOW()
FROM (
  SELECT 'Levothyroxine' AS med, 1 AS branch_id, 'LT2601' AS batch_number, 300 AS expiry_days, 2.10 AS purchase_price, 3.50 AS selling_price, 180 AS qty
  UNION ALL SELECT 'Levothyroxine', 1, 'LT2602', 420, 2.10, 3.50, 12
  UNION ALL SELECT 'Levothyroxine', 2, 'LT2601', 300, 2.10, 3.50, 150
  UNION ALL SELECT 'Pantoprazole', 1, 'PT2601', 260, 3.20, 5.00, 240
  UNION ALL SELECT 'Pantoprazole', 2, 'PT2601', 260, 3.20, 5.00, 200
  UNION ALL SELECT 'Pantoprazole', 2, 'PT2602', 24, 3.20, 5.00, 60
  UNION ALL SELECT 'Clopidogrel', 1, 'CL2601', 340, 4.00, 6.50, 170
  UNION ALL SELECT 'Clopidogrel', 2, 'CL2601', 340, 4.00, 6.50, 140
  UNION ALL SELECT 'Furosemide', 1, 'FU2601', 380, 1.80, 3.00, 210
  UNION ALL SELECT 'Furosemide', 2, 'FU2601', 380, 1.80, 3.00, 165
  UNION ALL SELECT 'Sitagliptin', 1, 'ST2601', 290, 9.50, 15.00, 90
  UNION ALL SELECT 'Sitagliptin', 2, 'ST2601', 290, 9.50, 15.00, 75
  UNION ALL SELECT 'Montelukast', 1, 'MO2601', 310, 3.80, 6.00, 160
  UNION ALL SELECT 'Montelukast', 2, 'MO2601', 310, 3.80, 6.00, 130
  UNION ALL SELECT 'Loratadine', 1, 'LR2601', 450, 1.20, 2.00, 300
  UNION ALL SELECT 'Loratadine', 2, 'LR2601', 450, 1.20, 2.00, 260
  UNION ALL SELECT 'Diclofenac Gel', 1, 'DG2601', 210, 5.50, 9.00, 85
  UNION ALL SELECT 'Diclofenac Gel', 2, 'DG2601', 210, 5.50, 9.00, 70
  UNION ALL SELECT 'Betamethasone Cream', 1, 'BC2601', 240, 4.20, 7.00, 95
  UNION ALL SELECT 'Betamethasone Cream', 2, 'BC2601', 240, 4.20, 7.00, 80
  UNION ALL SELECT 'Oral Rehydration Salts', 1, 'OR2601', 500, 0.60, 1.20, 400
  UNION ALL SELECT 'Oral Rehydration Salts', 2, 'OR2601', 500, 0.60, 1.20, 350
  UNION ALL SELECT 'Paracetamol', 1, 'PC2603', 330, 0.80, 1.50, 500
  UNION ALL SELECT 'Amoxicillin', 2, 'AM2603', 300, 2.40, 4.00, 220
  UNION ALL SELECT 'Ibuprofen', 1, 'IB2603', 365, 1.60, 2.80, 280
  UNION ALL SELECT 'Cough Syrup', 2, 'CS2603', 18, 2.90, 4.50, 45
) x
JOIN medicines m ON m.name = x.med;

-- 3) Stock movements for every batch created above (ids > 64) ----------------
INSERT INTO stock_movements (organization_id, branch_id, medicine_id, batch_id, movement_type, quantity, reference_type, reference_id, reason, performed_by, occurred_at, created_at, updated_at)
SELECT 1, b.branch_id, b.medicine_id, b.id, 'PURCHASE_RECEIPT', b.quantity_on_hand, 'OPENING', NULL, 'Demo stock receipt', 1, DATE_SUB(NOW(), INTERVAL 6 DAY), NOW(), NOW()
FROM medicine_batches b WHERE b.id > 64;

-- 4) Four more suppliers ------------------------------------------------------
INSERT INTO suppliers (organization_id, name, contact_person, phone, email, address, active, created_at, updated_at) VALUES
(1, 'MediCore Distributors', 'Anita Verghese', '+91-98200-44120', 'orders@medicore.example', '14 Industrial Estate, Pune', 1, NOW(), NOW()),
(1, 'Apex Pharma Logistics', 'Daniel Osei', '+233-30-274-8810', 'sales@apexpharma.example', '22 Airport Road, Accra', 1, NOW(), NOW()),
(1, 'CurePoint Supplies', 'Mei-Ling Tan', '+65-6123-4490', 'hello@curepoint.example', '8 Tuas Avenue, Singapore', 1, NOW(), NOW()),
(1, 'VitalEdge Trading', 'Carlos Mendes', '+351-21-344-9020', 'trade@vitaledge.example', '77 Avenida Central, Lisbon', 1, NOW(), NOW());

-- 5) Four more purchase orders ------------------------------------------------
INSERT INTO purchase_orders (organization_id, branch_id, supplier_id, po_number, status, ordered_at, expected_at, received_at, created_by, notes, created_at, updated_at) VALUES
(1, 1, 4, 'PO-BR-NORTH-2026-000004', 'RECEIVED', DATE_SUB(NOW(), INTERVAL 9 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY), DATE_SUB(NOW(), INTERVAL 5 DAY), 1, 'Restock fast movers', NOW(), NOW()),
(1, 2, 5, 'PO-BR-EAST-2026-000005', 'APPROVED', DATE_SUB(NOW(), INTERVAL 3 DAY), DATE_ADD(NOW(), INTERVAL 4 DAY), NULL, 1, 'Quarterly endocrine restock', NOW(), NOW()),
(1, 1, 6, 'PO-BR-NORTH-2026-000006', 'DRAFT', DATE_SUB(NOW(), INTERVAL 1 DAY), DATE_ADD(NOW(), INTERVAL 7 DAY), NULL, 1, 'Draft - awaiting manager review', NOW(), NOW()),
(1, 2, 7, 'PO-BR-EAST-2026-000007', 'RECEIVED', DATE_SUB(NOW(), INTERVAL 12 DAY), DATE_SUB(NOW(), INTERVAL 8 DAY), DATE_SUB(NOW(), INTERVAL 8 DAY), 1, 'Topical range replenishment', NOW(), NOW());

INSERT INTO purchase_order_items (purchase_order_id, medicine_id, quantity_ordered, quantity_received, unit_cost, created_at, updated_at)
SELECT po.id, m.id, x.ordered_qty, x.received_qty, x.unit_cost, NOW(), NOW()
FROM (
  SELECT 'PO-BR-NORTH-2026-000004' AS po_number, 'Levothyroxine' AS med, 200 AS ordered_qty, 200 AS received_qty, 2.10 AS unit_cost
  UNION ALL SELECT 'PO-BR-NORTH-2026-000004', 'Pantoprazole', 250, 250, 3.20
  UNION ALL SELECT 'PO-BR-NORTH-2026-000004', 'Loratadine', 300, 300, 1.20
  UNION ALL SELECT 'PO-BR-EAST-2026-000005', 'Sitagliptin', 120, 0, 9.50
  UNION ALL SELECT 'PO-BR-EAST-2026-000005', 'Furosemide', 180, 0, 1.80
  UNION ALL SELECT 'PO-BR-NORTH-2026-000006', 'Clopidogrel', 150, 0, 4.00
  UNION ALL SELECT 'PO-BR-NORTH-2026-000006', 'Montelukast', 160, 0, 3.80
  UNION ALL SELECT 'PO-BR-NORTH-2026-000006', 'Diclofenac Gel', 90, 0, 5.50
  UNION ALL SELECT 'PO-BR-EAST-2026-000007', 'Diclofenac Gel', 80, 80, 5.50
  UNION ALL SELECT 'PO-BR-EAST-2026-000007', 'Betamethasone Cream', 100, 100, 4.20
  UNION ALL SELECT 'PO-BR-EAST-2026-000007', 'Oral Rehydration Salts', 400, 400, 0.60
) x
JOIN purchase_orders po ON po.po_number = x.po_number
JOIN medicines m ON m.name = x.med;

-- 6) Four more stock transfers (items reference real batches) -----------------
INSERT INTO stock_transfers (organization_id, from_branch_id, to_branch_id, transfer_number, status, requested_by, approved_by, dispatched_at, received_at, notes, created_at, updated_at) VALUES
(1, 2, 1, 'TR-00004', 'RECEIVED', 1, 2, DATE_SUB(NOW(), INTERVAL 4 DAY), DATE_SUB(NOW(), INTERVAL 3 DAY), 'Balance antibiotic stock', NOW(), NOW()),
(1, 1, 3, 'TR-00005', 'DISPATCHED', 1, 2, DATE_SUB(NOW(), INTERVAL 1 DAY), NULL, 'Supply new Westpark pharmacy shelf', NOW(), NOW()),
(1, 3, 1, 'TR-00006', 'REQUESTED', 1, NULL, NULL, NULL, 'Requesting ORS from Northside', NOW(), NOW()),
(1, 1, 2, 'TR-00007', 'RECEIVED', 1, 2, DATE_SUB(NOW(), INTERVAL 7 DAY), DATE_SUB(NOW(), INTERVAL 6 DAY), 'Share insulin stock', NOW(), NOW());

INSERT INTO stock_transfer_items (stock_transfer_id, medicine_id, batch_id, quantity, created_at, updated_at)
SELECT t.id, x.med_id, b.id, x.qty, NOW(), NOW()
FROM (
  SELECT 'TR-00004' AS transfer_number, (SELECT id FROM medicines WHERE name = 'Amoxicillin') AS med_id, 2 AS branch_id, 40 AS qty
  UNION ALL SELECT 'TR-00004', (SELECT id FROM medicines WHERE name = 'Paracetamol'), 2, 100
  UNION ALL SELECT 'TR-00005', (SELECT id FROM medicines WHERE name = 'Ibuprofen'), 1, 60
  UNION ALL SELECT 'TR-00005', (SELECT id FROM medicines WHERE name = 'Loratadine'), 1, 80
  UNION ALL SELECT 'TR-00006', (SELECT id FROM medicines WHERE name = 'Oral Rehydration Salts'), 3, 50
  UNION ALL SELECT 'TR-00007', (SELECT id FROM medicines WHERE name = 'Insulin Glargine'), 1, 25
  UNION ALL SELECT 'TR-00007', (SELECT id FROM medicines WHERE name = 'Cetirizine'), 1, 90
) x
JOIN stock_transfers t ON t.transfer_number = x.transfer_number
JOIN medicine_batches b ON b.medicine_id = x.med_id AND b.branch_id = x.branch_id;

-- 6b) Received transfers land as destination batches (same batch number) -----
INSERT IGNORE INTO medicine_batches (organization_id, medicine_id, branch_id, batch_number, expiry_date, purchase_price, selling_price, quantity_on_hand, created_at, updated_at)
SELECT 1, sti.medicine_id, t.to_branch_id, sb.batch_number, sb.expiry_date, sb.purchase_price, sb.selling_price, sti.quantity, NOW(), NOW()
FROM stock_transfer_items sti
JOIN stock_transfers t ON t.id = sti.stock_transfer_id
JOIN medicine_batches sb ON sb.id = sti.batch_id
WHERE t.transfer_number IN ('TR-00004', 'TR-00007');

-- 6c) Transfer movements: out of source, into destination --------------------
INSERT INTO stock_movements (organization_id, branch_id, medicine_id, batch_id, movement_type, quantity, reference_type, reference_id, reason, performed_by, occurred_at, created_at, updated_at)
SELECT 1, t.from_branch_id, sti.medicine_id, sti.batch_id, 'TRANSFER_OUT', -sti.quantity, 'STOCK_TRANSFER', t.id, CONCAT('Transfer dispatched ', t.transfer_number), 1, COALESCE(t.dispatched_at, NOW()), NOW(), NOW()
FROM stock_transfer_items sti
JOIN stock_transfers t ON t.id = sti.stock_transfer_id
WHERE t.transfer_number IN ('TR-00004', 'TR-00005', 'TR-00007');

INSERT INTO stock_movements (organization_id, branch_id, medicine_id, batch_id, movement_type, quantity, reference_type, reference_id, reason, performed_by, occurred_at, created_at, updated_at)
SELECT 1, t.to_branch_id, sti.medicine_id, db.id, 'TRANSFER_IN', sti.quantity, 'STOCK_TRANSFER', t.id, CONCAT('Transfer received ', t.transfer_number), 1, COALESCE(t.received_at, NOW()), NOW(), NOW()
FROM stock_transfer_items sti
JOIN stock_transfers t ON t.id = sti.stock_transfer_id
JOIN medicine_batches db ON db.medicine_id = sti.medicine_id AND db.branch_id = t.to_branch_id
  AND db.batch_number = (SELECT batch_number FROM medicine_batches WHERE id = sti.batch_id)
WHERE t.transfer_number IN ('TR-00004', 'TR-00007');
