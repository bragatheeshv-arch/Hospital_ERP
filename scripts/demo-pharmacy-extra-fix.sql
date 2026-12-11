-- Correct transfer items for TR-00004..TR-00007 (name-suffix tolerant, one batch per line)
DELETE sti FROM stock_transfer_items sti JOIN stock_transfers t ON t.id = sti.stock_transfer_id WHERE t.transfer_number IN ('TR-00004','TR-00005','TR-00006','TR-00007');

-- WEST (branch 3) has no batches yet; give it an ORS batch so TR-00006 has a source line
INSERT IGNORE INTO medicine_batches (organization_id, medicine_id, branch_id, batch_number, expiry_date, purchase_price, selling_price, quantity_on_hand, created_at, updated_at)
SELECT 1, id, 3, 'OR2601', DATE_ADD(CURDATE(), INTERVAL 500 DAY), 0.60, 1.20, 200, NOW(), NOW()
FROM medicines WHERE name = 'Oral Rehydration Salts';

INSERT INTO stock_transfer_items (stock_transfer_id, medicine_id, batch_id, quantity, created_at, updated_at)
SELECT t.id, m.id, b.id, x.qty, NOW(), NOW()
FROM (
  SELECT 'TR-00004' AS transfer_number, 'Amoxicillin%' AS med_like, 2 AS branch_id, 40 AS qty
  UNION ALL SELECT 'TR-00004', 'Paracetamol%', 2, 100
  UNION ALL SELECT 'TR-00005', 'Ibuprofen%', 1, 60
  UNION ALL SELECT 'TR-00005', 'Loratadine', 1, 80
  UNION ALL SELECT 'TR-00006', 'Oral Rehydration Salts', 3, 50
  UNION ALL SELECT 'TR-00007', 'Insulin Glargine%', 1, 25
  UNION ALL SELECT 'TR-00007', 'Cetirizine%', 1, 90
) x
JOIN stock_transfers t ON t.transfer_number = x.transfer_number
JOIN medicines m ON m.name LIKE x.med_like
JOIN medicine_batches b ON b.id = (SELECT MIN(b2.id) FROM medicine_batches b2 WHERE b2.medicine_id = m.id AND b2.branch_id = x.branch_id);
