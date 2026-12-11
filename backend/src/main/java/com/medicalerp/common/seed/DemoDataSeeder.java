package com.medicalerp.common.seed;

import com.medicalerp.billing.entity.Invoice;
import com.medicalerp.billing.entity.InvoiceItem;
import com.medicalerp.billing.entity.InvoiceItemType;
import com.medicalerp.billing.entity.InvoiceStatus;
import com.medicalerp.billing.entity.Payment;
import com.medicalerp.billing.entity.PaymentMethod;
import com.medicalerp.billing.entity.Refund;
import com.medicalerp.billing.repository.InvoiceItemRepository;
import com.medicalerp.billing.repository.InvoiceRepository;
import com.medicalerp.billing.repository.PaymentRepository;
import com.medicalerp.billing.repository.RefundRepository;
import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.consultation.entity.Prescription;
import com.medicalerp.consultation.entity.PrescriptionStatus;
import com.medicalerp.consultation.repository.PrescriptionRepository;
import com.medicalerp.inventory.entity.MovementType;
import com.medicalerp.inventory.entity.PurchaseOrder;
import com.medicalerp.inventory.entity.PurchaseOrderItem;
import com.medicalerp.inventory.entity.PurchaseOrderStatus;
import com.medicalerp.inventory.entity.StockMovement;
import com.medicalerp.inventory.entity.StockTransfer;
import com.medicalerp.inventory.entity.StockTransferItem;
import com.medicalerp.inventory.entity.Supplier;
import com.medicalerp.inventory.entity.TransferStatus;
import com.medicalerp.inventory.repository.PurchaseOrderItemRepository;
import com.medicalerp.inventory.repository.PurchaseOrderRepository;
import com.medicalerp.inventory.repository.StockMovementRepository;
import com.medicalerp.inventory.repository.StockTransferItemRepository;
import com.medicalerp.inventory.repository.StockTransferRepository;
import com.medicalerp.inventory.repository.SupplierRepository;
import com.medicalerp.notification.entity.Notification;
import com.medicalerp.notification.entity.NotificationType;
import com.medicalerp.notification.repository.NotificationRepository;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.patient.entity.Patient;
import com.medicalerp.patient.repository.PatientRepository;
import com.medicalerp.pharmacy.entity.Dispensing;
import com.medicalerp.pharmacy.entity.DispensingItem;
import com.medicalerp.pharmacy.entity.Medicine;
import com.medicalerp.pharmacy.entity.MedicineBatch;
import com.medicalerp.pharmacy.repository.DispensingItemRepository;
import com.medicalerp.pharmacy.repository.DispensingRepository;
import com.medicalerp.pharmacy.repository.MedicineBatchRepository;
import com.medicalerp.pharmacy.repository.MedicineRepository;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Random;

/**
 * Development-only demo seed for the pharmacy, inventory and billing lanes
 * (medicines, batches, suppliers, stock ledger, purchase orders, transfers,
 * dispensings, invoices/payments/refunds and notifications), so dashboards
 * show non-zero pharmacy and billing figures on an empty local DB.
 *
 * <p>Each section is independently idempotent: it is skipped when its table
 * already has rows. All randomness comes from a single {@code Random(42)}
 * created per run, and business dates are spread over the last 30 days.
 * Runs only with the dev profile via {@code DevSeedRunner} (@Order 90).</p>
 *
 * <p>Entity-shape notes honoured here: pharmacy/inventory headers and items
 * use {@code Organization}/{@code Branch}/{@code Medicine} associations,
 * billing/notification/prescription rows use plain {@code Long} id fields,
 * and {@code Dispensing.prescriptionId} is {@code nullable=false} — so
 * dispensings are only created against real ISSUED prescriptions and the
 * section is skipped gracefully when none exist.</p>
 */
@Component
@Profile("dev")
@Order(90)
public class DemoDataSeeder implements DevSeedStep {

    private static final Logger log = LoggerFactory.getLogger(DemoDataSeeder.class);

    private static final String ORG_CODE = "MHG";
    private static final String BR_NORTH = "BR-NORTH";
    private static final String BR_EAST = "BR-EAST";
    private static final String BR_WEST = "BR-WEST";

    // ------------------------------------------------------------------ catalogue

    private record MedTemplate(String name, String genericName, String category, String manufacturer,
                               String form, String strength, int reorderLevel,
                               BigDecimal purchasePrice, BigDecimal sellingPrice) {}

    private record SupplierTemplate(String name, String contactPerson, String phone,
                                    String email, String address) {}

    private static final List<MedTemplate> MEDICINES = List.of(
            new MedTemplate("Paracetamol 500mg", "Paracetamol", "Analgesic", "NovaPharm Labs",
                    "Tablet", "500mg", 30, new BigDecimal("1.20"), new BigDecimal("3.50")),
            new MedTemplate("Amoxicillin 250mg", "Amoxicillin", "Antibiotic", "Apex Generics",
                    "Capsule", "250mg", 25, new BigDecimal("4.50"), new BigDecimal("12.00")),
            new MedTemplate("Ibuprofen 400mg", "Ibuprofen", "Analgesic", "NovaPharm Labs",
                    "Tablet", "400mg", 30, new BigDecimal("2.00"), new BigDecimal("5.50")),
            new MedTemplate("Metformin 500mg", "Metformin", "Antidiabetic", "Wellcare Biotech",
                    "Tablet", "500mg", 50, new BigDecimal("1.80"), new BigDecimal("4.00")),
            new MedTemplate("Amlodipine 5mg", "Amlodipine", "Antihypertensive", "Summit Pharma",
                    "Tablet", "5mg", 40, new BigDecimal("2.50"), new BigDecimal("6.00")),
            new MedTemplate("Cetirizine 10mg", "Cetirizine", "Antihistamine", "Apex Generics",
                    "Tablet", "10mg", 30, new BigDecimal("1.00"), new BigDecimal("3.00")),
            new MedTemplate("Omeprazole 20mg", "Omeprazole", "Gastrointestinal", "NovaPharm Labs",
                    "Capsule", "20mg", 30, new BigDecimal("3.20"), new BigDecimal("8.50")),
            new MedTemplate("Azithromycin 250mg", "Azithromycin", "Antibiotic", "Summit Pharma",
                    "Tablet", "250mg", 20, new BigDecimal("6.00"), new BigDecimal("15.00")),
            new MedTemplate("Salbutamol Inhaler", "Salbutamol", "Bronchodilator", "Wellcare Biotech",
                    "Inhaler", "100mcg/dose", 15, new BigDecimal("25.00"), new BigDecimal("60.00")),
            new MedTemplate("Insulin Glargine", "Insulin Glargine", "Antidiabetic", "Summit Pharma",
                    "Injection", "100 IU/ml", 30, new BigDecimal("180.00"), new BigDecimal("420.00")),
            new MedTemplate("Vitamin D3", "Cholecalciferol", "Supplement", "Wellcare Biotech",
                    "Capsule", "1000 IU", 40, new BigDecimal("2.00"), new BigDecimal("5.00")),
            new MedTemplate("Ferrous Sulfate", "Ferrous Sulfate", "Supplement", "Apex Generics",
                    "Tablet", "200mg", 30, new BigDecimal("1.50"), new BigDecimal("4.00")),
            new MedTemplate("Atorvastatin 10mg", "Atorvastatin", "Statin", "NovaPharm Labs",
                    "Tablet", "10mg", 40, new BigDecimal("3.00"), new BigDecimal("7.50")),
            new MedTemplate("Losartan 50mg", "Losartan", "Antihypertensive", "Summit Pharma",
                    "Tablet", "50mg", 35, new BigDecimal("3.50"), new BigDecimal("8.00")),
            new MedTemplate("Prednisolone 5mg", "Prednisolone", "Corticosteroid", "Apex Generics",
                    "Tablet", "5mg", 25, new BigDecimal("2.80"), new BigDecimal("7.00")),
            new MedTemplate("Cough Syrup", "Cough Syrup", "Antitussive", "Wellcare Biotech",
                    "Syrup", "100ml", 20, new BigDecimal("18.00"), new BigDecimal("45.00"))
    );

    private static final List<SupplierTemplate> SUPPLIERS = List.of(
            new SupplierTemplate("NovaBridge Pharmaceuticals", "Sarah Linden", "+1-555-0181",
                    "orders@novabridge.example", "420 Industrial Pkwy, Springfield, IL"),
            new SupplierTemplate("SummitCare Distribution", "David Osei", "+1-555-0182",
                    "sales@summitcare.example", "88 Warehouse District, Springfield, IL"),
            new SupplierTemplate("WellSource Medical Supply", "Marta Kline", "+1-555-0183",
                    "hello@wellsource.example", "15 Commerce Blvd, Springfield, IL")
    );

    private record PoItemSpec(Medicine medicine, int ordered, int received, BigDecimal unitCost) {}
    private record TransferItemSpec(Medicine medicine, MedicineBatch batch, int quantity) {}
    private record InvoiceItemSpec(InvoiceItemType type, String description, int quantity, BigDecimal unitPrice) {}
    private record Stock(List<Medicine> medicines, List<Supplier> suppliers) {}

    // ------------------------------------------------------------------ repos

    private final OrganizationRepository organizationRepository;
    private final BranchRepository branchRepository;
    private final UserRepository userRepository;
    private final PatientRepository patientRepository;
    private final MedicineRepository medicineRepository;
    private final MedicineBatchRepository medicineBatchRepository;
    private final SupplierRepository supplierRepository;
    private final StockMovementRepository stockMovementRepository;
    private final PurchaseOrderRepository purchaseOrderRepository;
    private final PurchaseOrderItemRepository purchaseOrderItemRepository;
    private final StockTransferRepository stockTransferRepository;
    private final StockTransferItemRepository stockTransferItemRepository;
    private final DispensingRepository dispensingRepository;
    private final DispensingItemRepository dispensingItemRepository;
    private final PrescriptionRepository prescriptionRepository;
    private final InvoiceRepository invoiceRepository;
    private final InvoiceItemRepository invoiceItemRepository;
    private final PaymentRepository paymentRepository;
    private final RefundRepository refundRepository;
    private final NotificationRepository notificationRepository;

    public DemoDataSeeder(OrganizationRepository organizationRepository,
                          BranchRepository branchRepository,
                          UserRepository userRepository,
                          PatientRepository patientRepository,
                          MedicineRepository medicineRepository,
                          MedicineBatchRepository medicineBatchRepository,
                          SupplierRepository supplierRepository,
                          StockMovementRepository stockMovementRepository,
                          PurchaseOrderRepository purchaseOrderRepository,
                          PurchaseOrderItemRepository purchaseOrderItemRepository,
                          StockTransferRepository stockTransferRepository,
                          StockTransferItemRepository stockTransferItemRepository,
                          DispensingRepository dispensingRepository,
                          DispensingItemRepository dispensingItemRepository,
                          PrescriptionRepository prescriptionRepository,
                          InvoiceRepository invoiceRepository,
                          InvoiceItemRepository invoiceItemRepository,
                          PaymentRepository paymentRepository,
                          RefundRepository refundRepository,
                          NotificationRepository notificationRepository) {
        this.organizationRepository = organizationRepository;
        this.branchRepository = branchRepository;
        this.userRepository = userRepository;
        this.patientRepository = patientRepository;
        this.medicineRepository = medicineRepository;
        this.medicineBatchRepository = medicineBatchRepository;
        this.supplierRepository = supplierRepository;
        this.stockMovementRepository = stockMovementRepository;
        this.purchaseOrderRepository = purchaseOrderRepository;
        this.purchaseOrderItemRepository = purchaseOrderItemRepository;
        this.stockTransferRepository = stockTransferRepository;
        this.stockTransferItemRepository = stockTransferItemRepository;
        this.dispensingRepository = dispensingRepository;
        this.dispensingItemRepository = dispensingItemRepository;
        this.prescriptionRepository = prescriptionRepository;
        this.invoiceRepository = invoiceRepository;
        this.invoiceItemRepository = invoiceItemRepository;
        this.paymentRepository = paymentRepository;
        this.refundRepository = refundRepository;
        this.notificationRepository = notificationRepository;
    }

    // ------------------------------------------------------------------ orchestration

    @Override
    public void seed() {
        Organization organization = organizationRepository.findByCode(ORG_CODE).orElse(null);
        if (organization == null) {
            log.info("DemoDataSeeder skipped: organization {} is not present", ORG_CODE);
            return;
        }
        Map<String, Branch> branches = new LinkedHashMap<>();
        for (String code : List.of(BR_NORTH, BR_EAST, BR_WEST)) {
            branchRepository.findByOrganizationIdAndCode(organization.getId(), code)
                    .ifPresent(branch -> branches.put(code, branch));
        }
        Branch north = branches.get(BR_NORTH);
        Branch east = branches.get(BR_EAST);
        if (north == null || east == null) {
            log.info("DemoDataSeeder skipped: BR-NORTH/BR-EAST branches are not present (found {})",
                    branches.keySet());
            return;
        }

        Random random = new Random(42);
        Instant now = Instant.now();
        Long inventoryUserId = userIdByEmail("inventory@mederp.dev");
        Long pharmacistUserId = userIdByEmail("pharmacist@mederp.dev");
        Long billingUserId = firstUserId("accounts@mederp.dev", "branchadmin@mederp.dev",
                "pharmacist@mederp.dev");

        Stock stock = seedSection1(organization, north, east, random, now, inventoryUserId);
        List<Medicine> medicines = stock.medicines();
        List<Supplier> suppliers = stock.suppliers();

        Map<Long, Map<Long, List<MedicineBatch>>> batchesByBranch = loadBatchesByBranch();

        if (!medicines.isEmpty()) {
            seedPurchaseOrders(organization, branches, suppliers, medicines, now, inventoryUserId);
            seedTransfers(organization, north, east, medicines, batchesByBranch, now,
                    inventoryUserId, pharmacistUserId);
            seedDispensings(organization, branches, batchesByBranch, pharmacistUserId, now, random);
        } else {
            log.info("DemoDataSeeder: purchase orders / transfers / dispensings skipped, no medicines available");
        }

        Long firstPaidInvoiceId = seedBilling(organization, branches, billingUserId, now, random);
        seedNotifications(organization, branches, now, firstPaidInvoiceId,
                medicineByName(medicines, "Metformin 500mg"));
    }

    // ------------------------------------------------------------------ section 1

    private Stock seedSection1(Organization organization, Branch north, Branch east,
                               Random random, Instant now, Long inventoryUserId) {
        // Medicines
        List<Medicine> medicines;
        if (medicineRepository.countByOrganizationId(organization.getId()) == 0) {
            medicines = new ArrayList<>();
            for (MedTemplate template : MEDICINES) {
                Medicine medicine = new Medicine();
                medicine.setOrganization(organization);
                medicine.setName(template.name());
                medicine.setGenericName(template.genericName());
                medicine.setCategory(template.category());
                medicine.setManufacturer(template.manufacturer());
                medicine.setForm(template.form());
                medicine.setStrength(template.strength());
                medicine.setReorderLevel(template.reorderLevel());
                medicine.setActive(true);
                medicines.add(medicineRepository.save(medicine));
            }
            log.info("DemoDataSeeder section 1: seeded {} medicines", medicines.size());
        } else {
            medicines = medicineRepository.findAll().stream()
                    .filter(m -> m.getOrganization() != null
                            && organization.getId().equals(m.getOrganization().getId()))
                    .toList();
            log.info("DemoDataSeeder section 1: medicines already present ({}), skipped", medicines.size());
        }

        // Suppliers
        List<Supplier> suppliers = supplierRepository.findByOrganizationIdOrderByNameAsc(organization.getId());
        if (suppliers.isEmpty()) {
            suppliers = new ArrayList<>();
            for (SupplierTemplate template : SUPPLIERS) {
                Supplier supplier = new Supplier();
                supplier.setOrganization(organization);
                supplier.setName(template.name());
                supplier.setContactPerson(template.contactPerson());
                supplier.setPhone(template.phone());
                supplier.setEmail(template.email());
                supplier.setAddress(template.address());
                supplier.setActive(true);
                suppliers.add(supplierRepository.save(supplier));
            }
            log.info("DemoDataSeeder section 1: seeded {} suppliers", suppliers.size());
        } else {
            log.info("DemoDataSeeder section 1: suppliers already present ({}), skipped", suppliers.size());
        }

        // Batches + opening stock movements
        if (medicineBatchRepository.count() > 0) {
            log.info("DemoDataSeeder section 1: medicine batches already present, skipped");
        } else if (medicines.isEmpty()) {
            log.info("DemoDataSeeder section 1: batches skipped, no medicines available");
        } else {
            Map<String, Medicine> medicineByName = new HashMap<>();
            for (Medicine medicine : medicines) {
                medicineByName.put(medicine.getName(), medicine);
            }
            List<MedicineBatch> created = new ArrayList<>();
            LocalDate today = LocalDate.now();
            for (Branch branch : List.of(north, east)) {
                boolean isNorth = branch.getId().equals(north.getId());
                for (int i = 0; i < MEDICINES.size(); i++) {
                    MedTemplate template = MEDICINES.get(i);
                    Medicine medicine = medicineByName.get(template.name());
                    if (medicine == null) {
                        continue;
                    }
                    boolean lowStockAtNorth = isNorth
                            && (template.name().startsWith("Metformin")
                            || template.name().startsWith("Insulin Glargine"));
                    for (int b = 0; b < 2; b++) {
                        int quantity;
                        if (lowStockAtNorth) {
                            quantity = template.name().startsWith("Metformin") ? (b == 0 ? 6 : 8) : (b == 0 ? 4 : 5);
                        } else {
                            quantity = b == 0 ? 70 + random.nextInt(180) : 50 + random.nextInt(150);
                        }
                        boolean expiringSoon = isNorth && b == 0
                                && template.name().startsWith("Cetirizine");
                        LocalDate expiry = expiringSoon
                                ? today.plusDays(14)
                                : today.plusDays(45 + random.nextInt(356));

                        MedicineBatch batch = new MedicineBatch();
                        batch.setOrganization(organization);
                        batch.setBranch(branch);
                        batch.setMedicine(medicine);
                        batch.setBatchNumber(String.format(Locale.ROOT, "BT24%02d%c", i + 1, b == 0 ? 'A' : 'B'));
                        batch.setExpiryDate(expiry);
                        batch.setPurchasePrice(template.purchasePrice());
                        batch.setSellingPrice(template.sellingPrice());
                        batch.setQuantityOnHand(quantity);
                        created.add(medicineBatchRepository.save(batch));
                    }
                }
            }
            log.info("DemoDataSeeder section 1: seeded {} medicine batches (2 per medicine at BR-NORTH/BR-EAST)",
                    created.size());

            if (stockMovementRepository.count() == 0) {
                int movements = 0;
                for (MedicineBatch batch : created) {
                    StockMovement movement = new StockMovement();
                    movement.setOrganization(organization);
                    movement.setBranch(batch.getBranch());
                    movement.setMedicine(batch.getMedicine());
                    movement.setBatch(batch);
                    movement.setMovementType(MovementType.PURCHASE_RECEIPT);
                    movement.setQuantity(batch.getQuantityOnHand());
                    movement.setReferenceType("MEDICINE_BATCH");
                    movement.setReferenceId(batch.getId());
                    movement.setReason("Opening stock (demo seed)");
                    movement.setPerformedBy(inventoryUserId);
                    movement.setOccurredAt(now.minus(Duration.ofDays(1 + random.nextInt(20))));
                    stockMovementRepository.save(movement);
                    movements++;
                }
                log.info("DemoDataSeeder section 1: seeded {} PURCHASE_RECEIPT stock movements", movements);
            } else {
                log.info("DemoDataSeeder section 1: stock movements already present, skipped");
            }
        }

        return new Stock(medicines, suppliers);
    }

    // ------------------------------------------------------------------ section 2: purchase orders

    private void seedPurchaseOrders(Organization organization, Map<String, Branch> branches,
                                    List<Supplier> suppliers, List<Medicine> medicines,
                                    Instant now, Long inventoryUserId) {
        if (purchaseOrderRepository.count() > 0) {
            log.info("DemoDataSeeder section 2: purchase orders already present, skipped");
            return;
        }
        if (suppliers.isEmpty() || medicines.size() < 15) {
            log.info("DemoDataSeeder section 2: purchase orders skipped, suppliers/medicines incomplete");
            return;
        }
        Branch north = branches.get(BR_NORTH);
        Branch east = branches.get(BR_EAST);
        Map<String, Medicine> byName = medicineByName(medicines);

        createPurchaseOrder(organization, north, suppliers.get(0),
                "PO-BR-NORTH-2026-000001", PurchaseOrderStatus.RECEIVED,
                now.minus(Duration.ofDays(12)), now.minus(Duration.ofDays(6)), now.minus(Duration.ofDays(5)),
                inventoryUserId, "Demo seed purchase order (received)",
                List.of(
                        new PoItemSpec(byName.get("Paracetamol 500mg"), 200, 200, templatePrice("Paracetamol 500mg")),
                        new PoItemSpec(byName.get("Amlodipine 5mg"), 150, 150, templatePrice("Amlodipine 5mg")),
                        new PoItemSpec(byName.get("Atorvastatin 10mg"), 120, 120, templatePrice("Atorvastatin 10mg"))));

        createPurchaseOrder(organization, east, suppliers.get(1 % suppliers.size()),
                "PO-BR-EAST-2026-000002", PurchaseOrderStatus.APPROVED,
                now.minus(Duration.ofDays(3)), now.plus(Duration.ofDays(7)), null,
                inventoryUserId, "Demo seed purchase order (approved)",
                List.of(
                        new PoItemSpec(byName.get("Amoxicillin 250mg"), 100, 0, templatePrice("Amoxicillin 250mg")),
                        new PoItemSpec(byName.get("Omeprazole 20mg"), 80, 0, templatePrice("Omeprazole 20mg")),
                        new PoItemSpec(byName.get("Vitamin D3"), 150, 0, templatePrice("Vitamin D3"))));

        createPurchaseOrder(organization, north, suppliers.get(2 % suppliers.size()),
                "PO-BR-NORTH-2026-000003", PurchaseOrderStatus.DRAFT,
                now.minus(Duration.ofDays(1)), now.plus(Duration.ofDays(14)), null,
                inventoryUserId, "Demo seed purchase order (draft)",
                List.of(
                        new PoItemSpec(byName.get("Ibuprofen 400mg"), 90, 0, templatePrice("Ibuprofen 400mg")),
                        new PoItemSpec(byName.get("Cough Syrup"), 60, 0, templatePrice("Cough Syrup"))));

        log.info("DemoDataSeeder section 2: seeded 3 purchase orders (RECEIVED/APPROVED/DRAFT)");
    }

    private void createPurchaseOrder(Organization organization, Branch branch, Supplier supplier,
                                     String poNumber, PurchaseOrderStatus status,
                                     Instant orderedAt, Instant expectedAt, Instant receivedAt,
                                     Long createdBy, String notes, List<PoItemSpec> items) {
        if (branch == null || supplier == null
                || purchaseOrderRepository.existsByOrganizationIdAndPoNumber(organization.getId(), poNumber)) {
            return;
        }
        PurchaseOrder order = new PurchaseOrder();
        order.setOrganization(organization);
        order.setBranch(branch);
        order.setSupplier(supplier);
        order.setPoNumber(poNumber);
        order.setStatus(status);
        order.setOrderedAt(orderedAt);
        order.setExpectedAt(expectedAt);
        order.setReceivedAt(receivedAt);
        order.setCreatedBy(createdBy);
        order.setNotes(notes);
        order = purchaseOrderRepository.saveAndFlush(order);
        for (PoItemSpec spec : items) {
            if (spec.medicine() == null) {
                continue;
            }
            PurchaseOrderItem item = new PurchaseOrderItem();
            item.setPurchaseOrder(order);
            item.setMedicine(spec.medicine());
            item.setQuantityOrdered(spec.ordered());
            item.setQuantityReceived(spec.received());
            item.setUnitCost(spec.unitCost());
            purchaseOrderItemRepository.save(item);
        }
    }

    // ------------------------------------------------------------------ section 2: transfers

    private void seedTransfers(Organization organization, Branch north, Branch east,
                               List<Medicine> medicines,
                               Map<Long, Map<Long, List<MedicineBatch>>> batchesByBranch,
                               Instant now, Long inventoryUserId, Long pharmacistUserId) {
        if (stockTransferRepository.count() > 0) {
            log.info("DemoDataSeeder section 2: stock transfers already present, skipped");
            return;
        }
        Map<String, Medicine> byName = medicineByName(medicines);
        Long requestedBy = inventoryUserId != null ? inventoryUserId : pharmacistUserId;
        int[] transferSeq = {1};

        // 1) RECEIVED  BR-NORTH -> BR-EAST (source decremented, destination credited)
        Medicine paracetamol = byName.get("Paracetamol 500mg");
        Medicine omeprazole = byName.get("Omeprazole 20mg");
        MedicineBatch paraNorth = firstBatch(batchesByBranch, north.getId(), paracetamol);
        MedicineBatch omeNorth = firstBatch(batchesByBranch, north.getId(), omeprazole);
        if (paracetamol != null && omeprazole != null && paraNorth != null && omeNorth != null
                && paraNorth.getQuantityOnHand() >= 20 && omeNorth.getQuantityOnHand() >= 15) {
            StockTransfer transfer = createTransfer(organization, north, east,
                    nextTransferNumber(organization.getId(), transferSeq), TransferStatus.RECEIVED,
                    requestedBy, requestedBy,
                    now.minus(Duration.ofDays(4)), now.minus(Duration.ofDays(2)),
                    "Demo seed transfer (received)",
                    List.of(new TransferItemSpec(paracetamol, paraNorth, 20),
                            new TransferItemSpec(omeprazole, omeNorth, 15)));
            moveStock(organization, transfer, north, east, paracetamol, paraNorth, 20,
                    now.minus(Duration.ofDays(4)), now.minus(Duration.ofDays(2)), requestedBy, batchesByBranch);
            moveStock(organization, transfer, north, east, omeprazole, omeNorth, 15,
                    now.minus(Duration.ofDays(4)), now.minus(Duration.ofDays(2)), requestedBy, batchesByBranch);
        }

        // 2) DISPATCHED  BR-EAST -> BR-NORTH (source decremented at dispatch, not yet credited)
        Medicine ibuprofen = byName.get("Ibuprofen 400mg");
        Medicine vitaminD = byName.get("Vitamin D3");
        MedicineBatch ibuEast = firstBatch(batchesByBranch, east.getId(), ibuprofen);
        MedicineBatch vitEast = firstBatch(batchesByBranch, east.getId(), vitaminD);
        if (ibuprofen != null && vitaminD != null && ibuEast != null && vitEast != null
                && ibuEast.getQuantityOnHand() >= 25 && vitEast.getQuantityOnHand() >= 30) {
            StockTransfer transfer = createTransfer(organization, east, north,
                    nextTransferNumber(organization.getId(), transferSeq), TransferStatus.DISPATCHED,
                    requestedBy, requestedBy,
                    now.minus(Duration.ofDays(1)), null,
                    "Demo seed transfer (dispatched)",
                    List.of(new TransferItemSpec(ibuprofen, ibuEast, 25),
                            new TransferItemSpec(vitaminD, vitEast, 30)));
            dispatchStock(organization, transfer, east, ibuprofen, ibuEast, 25,
                    now.minus(Duration.ofDays(1)), requestedBy);
            dispatchStock(organization, transfer, east, vitaminD, vitEast, 30,
                    now.minus(Duration.ofDays(1)), requestedBy);
        }

        // 3) REQUESTED  BR-NORTH -> BR-EAST (no quantity change yet)
        Medicine amlodipine = byName.get("Amlodipine 5mg");
        MedicineBatch amloNorth = firstBatch(batchesByBranch, north.getId(), amlodipine);
        if (amlodipine != null && amloNorth != null) {
            createTransfer(organization, north, east,
                    nextTransferNumber(organization.getId(), transferSeq), TransferStatus.REQUESTED,
                    requestedBy, null, null, null, "Demo seed transfer (requested)",
                    List.of(new TransferItemSpec(amlodipine, amloNorth, 40)));
        }

        log.info("DemoDataSeeder section 2: seeded stock transfers (RECEIVED/DISPATCHED/REQUESTED)");
    }

    private StockTransfer createTransfer(Organization organization, Branch from, Branch to,
                                         String transferNumber, TransferStatus status,
                                         Long requestedBy, Long approvedBy,
                                         Instant dispatchedAt, Instant receivedAt,
                                         String notes, List<TransferItemSpec> items) {
        StockTransfer transfer = new StockTransfer();
        transfer.setOrganization(organization);
        transfer.setFromBranch(from);
        transfer.setToBranch(to);
        transfer.setTransferNumber(transferNumber);
        transfer.setStatus(status);
        transfer.setRequestedBy(requestedBy);
        transfer.setApprovedBy(approvedBy);
        transfer.setDispatchedAt(dispatchedAt);
        transfer.setReceivedAt(receivedAt);
        transfer.setNotes(notes);
        transfer = stockTransferRepository.saveAndFlush(transfer);
        for (TransferItemSpec spec : items) {
            StockTransferItem item = new StockTransferItem();
            item.setStockTransfer(transfer);
            item.setMedicine(spec.medicine());
            item.setBatch(spec.batch());
            item.setQuantity(spec.quantity());
            stockTransferItemRepository.save(item);
        }
        return transfer;
    }

    /** Mirrors StockTransferService dispatch+receive: source out, same-numbered destination batch in. */
    private void moveStock(Organization organization, StockTransfer transfer, Branch from, Branch to,
                           Medicine medicine, MedicineBatch source, int quantity,
                           Instant dispatchedAt, Instant receivedAt, Long performedBy,
                           Map<Long, Map<Long, List<MedicineBatch>>> batchesByBranch) {
        source.setQuantityOnHand(Math.max(0, source.getQuantityOnHand() - quantity));
        medicineBatchRepository.save(source);
        stockMovement(organization, from, medicine, source, MovementType.TRANSFER_OUT, -quantity,
                "STOCK_TRANSFER", transfer.getId(), "Transfer " + transfer.getTransferNumber() + " dispatched",
                performedBy, dispatchedAt);

        MedicineBatch destination = batchByNumber(batchesByBranch, to.getId(), medicine.getId(),
                source.getBatchNumber());
        if (destination == null) {
            destination = new MedicineBatch();
            destination.setOrganization(organization);
            destination.setBranch(to);
            destination.setMedicine(medicine);
            destination.setBatchNumber(source.getBatchNumber());
            destination.setExpiryDate(source.getExpiryDate());
            destination.setPurchasePrice(source.getPurchasePrice());
            destination.setSellingPrice(source.getSellingPrice());
            destination.setQuantityOnHand(0);
            destination = medicineBatchRepository.saveAndFlush(destination);
        }
        destination.setQuantityOnHand(destination.getQuantityOnHand() + quantity);
        medicineBatchRepository.save(destination);
        stockMovement(organization, to, medicine, destination, MovementType.TRANSFER_IN, quantity,
                "STOCK_TRANSFER", transfer.getId(), "Transfer " + transfer.getTransferNumber() + " received",
                performedBy, receivedAt);
    }

    private void dispatchStock(Organization organization, StockTransfer transfer, Branch from,
                               Medicine medicine, MedicineBatch source, int quantity,
                               Instant dispatchedAt, Long performedBy) {
        source.setQuantityOnHand(Math.max(0, source.getQuantityOnHand() - quantity));
        medicineBatchRepository.save(source);
        stockMovement(organization, from, medicine, source, MovementType.TRANSFER_OUT, -quantity,
                "STOCK_TRANSFER", transfer.getId(), "Transfer " + transfer.getTransferNumber() + " dispatched",
                performedBy, dispatchedAt);
    }

    private StockMovement stockMovement(Organization organization, Branch branch, Medicine medicine,
                                        MedicineBatch batch, MovementType type, int quantity,
                                        String referenceType, Long referenceId, String reason,
                                        Long performedBy, Instant occurredAt) {
        StockMovement movement = new StockMovement();
        movement.setOrganization(organization);
        movement.setBranch(branch);
        movement.setMedicine(medicine);
        movement.setBatch(batch);
        movement.setMovementType(type);
        movement.setQuantity(quantity);
        movement.setReferenceType(referenceType);
        movement.setReferenceId(referenceId);
        movement.setReason(reason);
        movement.setPerformedBy(performedBy);
        movement.setOccurredAt(occurredAt);
        return stockMovementRepository.save(movement);
    }

    // ------------------------------------------------------------------ section 3: dispensings

    private void seedDispensings(Organization organization, Map<String, Branch> branches,
                                 Map<Long, Map<Long, List<MedicineBatch>>> batchesByBranch,
                                 Long pharmacistUserId, Instant now, Random random) {
        if (dispensingRepository.count() > 0) {
            log.info("DemoDataSeeder section 3: dispensings already present, skipped");
            return;
        }
        // Dispensing.prescriptionId / patientId / pharmacistId are all nullable=false,
        // so a null-prescription dispensing is not possible — skip gracefully without
        // a real ISSUED prescription (and a pharmacist user to attribute it to).
        if (pharmacistUserId == null) {
            log.info("DemoDataSeeder section 3: dispensings skipped, pharmacist@mederp.dev not present");
            return;
        }

        List<Prescription> issued = new ArrayList<>();
        for (String code : List.of(BR_NORTH, BR_EAST, BR_WEST)) {
            Branch branch = branches.get(code);
            if (branch == null) {
                continue;
            }
            issued.addAll(prescriptionRepository.findByBranchIdAndStatusInOrderByIssuedAtAsc(
                    branch.getId(), List.of(PrescriptionStatus.ISSUED)));
        }
        if (issued.isEmpty()) {
            log.info("DemoDataSeeder section 3: dispensings skipped, no ISSUED prescriptions "
                    + "(Dispensing.prescriptionId is NOT NULL, so null-prescription rows are not created)");
            return;
        }

        int created = 0;
        for (Prescription prescription : issued) {
            if (created >= 2) {
                break;
            }
            if (dispensingRepository.existsByPrescriptionId(prescription.getId())) {
                continue;
            }
            Branch branch = branches.values().stream()
                    .filter(b -> b.getId().equals(prescription.getBranchId()))
                    .findFirst().orElse(null);
            if (branch == null) {
                continue;
            }
            Map<Long, List<MedicineBatch>> byMedicine = batchesByBranch.getOrDefault(
                    branch.getId(), Map.of());
            if (byMedicine.isEmpty()) {
                continue; // e.g. BR-WEST has no seeded batches
            }

            // Pick 2 distinct medicines with a batch that can cover the dispense quantity.
            List<MedicineBatch> chosenBatches = new ArrayList<>();
            List<Integer> chosenQuantities = new ArrayList<>();
            List<Long> medicineIds = new ArrayList<>(byMedicine.keySet());
            medicineIds.sort(Long::compareTo);
            for (Long medicineId : medicineIds) {
                if (chosenBatches.size() >= 2) {
                    break;
                }
                for (MedicineBatch batch : byMedicine.get(medicineId)) {
                    int wanted = 5 + random.nextInt(11); // 5..15
                    if (batch.getQuantityOnHand() >= wanted
                            && batch.getExpiryDate().isAfter(LocalDate.now())) {
                        chosenBatches.add(batch);
                        chosenQuantities.add(wanted);
                        break;
                    }
                }
            }
            if (chosenBatches.size() < 2) {
                continue;
            }

            Instant dispensedAt = prescription.getIssuedAt() != null
                    && prescription.getIssuedAt().plus(Duration.ofHours(1)).isBefore(now)
                    ? prescription.getIssuedAt().plus(Duration.ofHours(1))
                    : now.minus(Duration.ofDays(1));

            BigDecimal total = BigDecimal.ZERO;
            List<BigDecimal> lineTotals = new ArrayList<>();
            for (int i = 0; i < chosenBatches.size(); i++) {
                BigDecimal lineTotal = money(chosenBatches.get(i).getSellingPrice()
                        .multiply(BigDecimal.valueOf(chosenQuantities.get(i))));
                lineTotals.add(lineTotal);
                total = total.add(lineTotal);
            }

            Dispensing dispensing = new Dispensing();
            dispensing.setOrganization(organization);
            dispensing.setBranch(branch);
            dispensing.setPrescriptionId(prescription.getId());
            dispensing.setPatientId(prescription.getPatientId());
            dispensing.setPharmacistId(pharmacistUserId);
            dispensing.setDispensedAt(dispensedAt);
            dispensing.setTotalAmount(money(total));
            dispensing.setNotes("Demo seed dispensing");
            dispensing = dispensingRepository.saveAndFlush(dispensing);

            for (int i = 0; i < chosenBatches.size(); i++) {
                MedicineBatch batch = chosenBatches.get(i);
                int quantity = chosenQuantities.get(i);

                DispensingItem item = new DispensingItem();
                item.setDispensing(dispensing);
                item.setMedicine(batch.getMedicine());
                item.setBatch(batch);
                item.setQuantity(quantity);
                item.setUnitPrice(batch.getSellingPrice());
                item.setLineTotal(lineTotals.get(i));
                dispensingItemRepository.save(item);

                batch.setQuantityOnHand(batch.getQuantityOnHand() - quantity);
                medicineBatchRepository.save(batch);

                stockMovement(organization, branch, batch.getMedicine(), batch, MovementType.DISPENSING,
                        -quantity, "DISPENSING", dispensing.getId(),
                        "Dispensed against prescription " + prescription.getId(),
                        pharmacistUserId, dispensedAt);
            }

            prescription.setStatus(PrescriptionStatus.DISPENSED);
            prescriptionRepository.save(prescription);
            created++;
        }

        if (created == 0) {
            log.info("DemoDataSeeder section 3: dispensings skipped, no ISSUED prescription had "
                    + "2 dispensable batches at its branch");
        } else {
            log.info("DemoDataSeeder section 3: seeded {} dispensings (2 items each), "
                    + "prescriptions marked DISPENSED", created);
        }
    }

    // ------------------------------------------------------------------ section 4: billing

    private Long seedBilling(Organization organization, Map<String, Branch> branches,
                             Long billingUserId, Instant now, Random random) {
        if (invoiceRepository.count() > 0) {
            log.info("DemoDataSeeder section 4: invoices already present, skipped");
            return null;
        }
        List<Patient> patients = patientRepository.findAll();
        if (patients.isEmpty()) {
            log.info("DemoDataSeeder section 4: billing skipped, no patients available");
            return null;
        }
        Map<Long, List<Patient>> patientsByBranch = new HashMap<>();
        for (Patient patient : patients) {
            Long branchId = patient.getBranch() != null ? patient.getBranch().getId() : null;
            if (branchId != null) {
                patientsByBranch.computeIfAbsent(branchId, k -> new ArrayList<>()).add(patient);
            }
        }

        String[] branchPlan = {BR_NORTH, BR_EAST, BR_NORTH, BR_EAST, BR_NORTH, BR_EAST, BR_NORTH,
                BR_EAST, BR_NORTH, BR_WEST, BR_WEST, BR_EAST, BR_WEST, BR_EAST};
        InvoiceStatus[] statusPlan = {
                InvoiceStatus.PAID, InvoiceStatus.PAID, InvoiceStatus.PAID, InvoiceStatus.PAID, InvoiceStatus.PAID,
                InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.PARTIALLY_PAID, InvoiceStatus.PARTIALLY_PAID,
                InvoiceStatus.PARTIALLY_PAID,
                InvoiceStatus.UNPAID, InvoiceStatus.UNPAID, InvoiceStatus.UNPAID, InvoiceStatus.UNPAID,
                InvoiceStatus.PARTIALLY_PAID // index 13: paid in full, then a partial refund
        };
        PaymentMethod[] methods = {PaymentMethod.CASH, PaymentMethod.CARD, PaymentMethod.UPI,
                PaymentMethod.BANK_TRANSFER};

        Map<Long, Integer> invoiceSeqByBranch = new HashMap<>();
        int[] receiptSeq = {1};
        Long firstPaidInvoiceId = null;
        int paymentCount = 0;

        for (int i = 0; i < branchPlan.length; i++) {
            Branch branch = branches.get(branchPlan[i]);
            if (branch == null) {
                continue;
            }
            List<Patient> branchPatients = patientsByBranch.getOrDefault(branch.getId(), List.of());
            Patient patient = !branchPatients.isEmpty()
                    ? branchPatients.get(i % branchPatients.size())
                    : patients.get(i % patients.size());

            List<InvoiceItemSpec> itemSpecs = buildInvoiceItems(i, random);
            BigDecimal subtotal = BigDecimal.ZERO;
            for (InvoiceItemSpec spec : itemSpecs) {
                subtotal = subtotal.add(money(spec.unitPrice().multiply(BigDecimal.valueOf(spec.quantity()))));
            }
            subtotal = money(subtotal);
            BigDecimal discount = (i % 4 == 3)
                    ? money(subtotal.multiply(new BigDecimal("0.05")))
                    : BigDecimal.ZERO.setScale(2);
            BigDecimal total = money(subtotal.subtract(discount));

            int daysAgo = i == 13 ? 14 : 2 + random.nextInt(28); // 2..29 days ago (14 for the refund case)
            Instant issuedAt = now.minus(Duration.ofDays(daysAgo)).minus(Duration.ofHours(random.nextInt(12)));

            int seq = invoiceSeqByBranch.merge(branch.getId(), 1, Integer::sum);
            String invoiceNumber = String.format(Locale.ROOT, "INV-%s-2026-%06d", branch.getCode(), seq);
            while (invoiceRepository.existsByInvoiceNumber(invoiceNumber)) {
                seq = invoiceSeqByBranch.merge(branch.getId(), 1, Integer::sum);
                invoiceNumber = String.format(Locale.ROOT, "INV-%s-2026-%06d", branch.getCode(), seq);
            }

            Invoice invoice = new Invoice();
            invoice.setOrganizationId(organization.getId());
            invoice.setBranchId(branch.getId());
            invoice.setInvoiceNumber(invoiceNumber);
            invoice.setPatientId(patient.getId());
            invoice.setStatus(InvoiceStatus.UNPAID);
            invoice.setSubtotal(subtotal);
            invoice.setDiscountAmount(discount);
            invoice.setTaxRate(BigDecimal.ZERO.setScale(2));
            invoice.setTaxAmount(BigDecimal.ZERO.setScale(2));
            invoice.setTotalAmount(total);
            invoice.setAmountPaid(BigDecimal.ZERO.setScale(2));
            invoice.setBalanceDue(total);
            invoice.setNotes("Demo seed invoice");
            invoice.setIssuedAt(issuedAt);
            invoice.setDueAt(LocalDate.ofInstant(issuedAt, ZoneOffset.UTC).plusDays(14));
            invoice.setCreatedBy(billingUserId);
            invoice = invoiceRepository.saveAndFlush(invoice);

            for (InvoiceItemSpec spec : itemSpecs) {
                InvoiceItem item = new InvoiceItem();
                item.setInvoiceId(invoice.getId());
                item.setItemType(spec.type());
                item.setDescription(spec.description());
                item.setQuantity(spec.quantity());
                item.setUnitPrice(spec.unitPrice());
                item.setLineTotal(money(spec.unitPrice().multiply(BigDecimal.valueOf(spec.quantity()))));
                invoiceItemRepository.save(item);
            }

            InvoiceStatus target = statusPlan[i];
            Instant paymentAt = issuedAt.plus(Duration.ofDays(1));
            if (target == InvoiceStatus.PAID && i != 13) {
                createPayment(invoice, total, methods[paymentCount % methods.length],
                        nextReceiptNumber(paymentAt, receiptSeq), billingUserId, paymentAt);
                paymentCount++;
                invoice.setAmountPaid(total);
                invoice.setBalanceDue(BigDecimal.ZERO.setScale(2));
                invoice.setStatus(InvoiceStatus.PAID);
                if (firstPaidInvoiceId == null) {
                    firstPaidInvoiceId = invoice.getId();
                }
            } else if (target == InvoiceStatus.PARTIALLY_PAID && i != 13) {
                int pct = 40 + random.nextInt(31); // 40..70%
                BigDecimal paid = money(total.multiply(BigDecimal.valueOf(pct))
                        .divide(BigDecimal.valueOf(100), 2, RoundingMode.HALF_UP));
                if (paid.compareTo(total) >= 0) {
                    paid = money(total.multiply(new BigDecimal("0.50")));
                }
                createPayment(invoice, paid, methods[paymentCount % methods.length],
                        nextReceiptNumber(paymentAt, receiptSeq), billingUserId, paymentAt);
                paymentCount++;
                invoice.setAmountPaid(paid);
                invoice.setBalanceDue(money(total.subtract(paid)));
                invoice.setStatus(InvoiceStatus.PARTIALLY_PAID);
            } else if (i == 13) {
                // Paid in full, then a partial refund — mirrors PaymentService.refund:
                // amount_paid falls by the refund, balance_due rises, status PARTIALLY_PAID.
                Payment payment = createPayment(invoice, total, methods[paymentCount % methods.length],
                        nextReceiptNumber(paymentAt, receiptSeq), billingUserId, paymentAt);
                paymentCount++;
                if (firstPaidInvoiceId == null) {
                    firstPaidInvoiceId = invoice.getId();
                }
                BigDecimal refundAmount = money(total.multiply(new BigDecimal("0.25")));
                Refund refund = new Refund();
                refund.setOrganizationId(organization.getId());
                refund.setBranchId(branch.getId());
                refund.setInvoiceId(invoice.getId());
                refund.setPaymentId(payment.getId());
                refund.setAmount(refundAmount);
                refund.setReason("Demo seed partial refund (service not rendered as billed)");
                refund.setApprovedBy(billingUserId);
                refund.setRefundedAt(paymentAt.plus(Duration.ofDays(2)));
                refundRepository.save(refund);

                BigDecimal newPaid = money(total.subtract(refundAmount));
                invoice.setAmountPaid(newPaid);
                invoice.setBalanceDue(money(total.subtract(newPaid)));
                invoice.setStatus(InvoiceStatus.PARTIALLY_PAID);
            }
            // UNPAID invoices keep amount_paid 0 / balance_due = total.
            invoiceRepository.save(invoice);
        }

        log.info("DemoDataSeeder section 4: seeded {} invoices (5 PAID, 4 PARTIALLY_PAID, 4 UNPAID, "
                + "1 paid-then-partially-refunded) with {} payments and 1 refund",
                branchPlan.length, paymentCount);
        return firstPaidInvoiceId;
    }

    private List<InvoiceItemSpec> buildInvoiceItems(int index, Random random) {
        BigDecimal consultation = new BigDecimal("500.00");
        BigDecimal laboratory = money(BigDecimal.valueOf(300 + random.nextInt(2201)));   // 300..2500
        BigDecimal pharmacy = money(BigDecimal.valueOf(150 + random.nextInt(1051)));     // 150..1200
        BigDecimal procedure = money(BigDecimal.valueOf(800 + random.nextInt(2201)));    // 800..3000
        return switch (index % 5) {
            case 0 -> List.of(
                    new InvoiceItemSpec(InvoiceItemType.CONSULTATION, "General consultation", 1, consultation),
                    new InvoiceItemSpec(InvoiceItemType.PHARMACY, "Pharmacy medicines", 2, pharmacy));
            case 1 -> List.of(
                    new InvoiceItemSpec(InvoiceItemType.LABORATORY, "Laboratory tests", 1, laboratory),
                    new InvoiceItemSpec(InvoiceItemType.CONSULTATION, "General consultation", 1, consultation));
            case 2 -> List.of(
                    new InvoiceItemSpec(InvoiceItemType.PROCEDURE, "Clinical procedure", 1, procedure),
                    new InvoiceItemSpec(InvoiceItemType.PHARMACY, "Pharmacy medicines", 1, pharmacy));
            case 3 -> List.of(
                    new InvoiceItemSpec(InvoiceItemType.CONSULTATION, "General consultation", 1, consultation),
                    new InvoiceItemSpec(InvoiceItemType.LABORATORY, "Laboratory tests", 1, laboratory),
                    new InvoiceItemSpec(InvoiceItemType.PHARMACY, "Pharmacy medicines", 1, pharmacy));
            default -> List.of(
                    new InvoiceItemSpec(InvoiceItemType.PHARMACY, "Pharmacy medicines", 1, pharmacy),
                    new InvoiceItemSpec(InvoiceItemType.PROCEDURE, "Clinical procedure", 1, procedure));
        };
    }

    private Payment createPayment(Invoice invoice, BigDecimal amount, PaymentMethod method,
                                  String receiptNumber, Long receivedBy, Instant receivedAt) {
        Payment payment = new Payment();
        payment.setOrganizationId(invoice.getOrganizationId());
        payment.setBranchId(invoice.getBranchId());
        payment.setInvoiceId(invoice.getId());
        payment.setReceiptNumber(receiptNumber);
        payment.setAmount(money(amount));
        payment.setMethod(method);
        payment.setReference("DEMO-" + receiptNumber);
        payment.setReceivedBy(receivedBy);
        payment.setReceivedAt(receivedAt);
        payment.setNotes("Demo seed payment");
        return paymentRepository.save(payment);
    }

    private String nextReceiptNumber(Instant receivedAt, int[] receiptSeq) {
        String prefix = "RCPT-" + LocalDate.ofInstant(receivedAt, ZoneOffset.UTC)
                .format(DateTimeFormatter.BASIC_ISO_DATE) + "-";
        String candidate;
        do {
            candidate = prefix + String.format(Locale.ROOT, "%06d", receiptSeq[0]++);
        } while (paymentRepository.existsByReceiptNumber(candidate));
        return candidate;
    }

    private String nextTransferNumber(Long organizationId, int[] transferSeq) {
        String candidate;
        do {
            candidate = String.format(Locale.ROOT, "TR-%05d", transferSeq[0]++);
        } while (stockTransferRepository.existsByOrganizationIdAndTransferNumber(organizationId, candidate));
        return candidate;
    }

    // ------------------------------------------------------------------ section 5: notifications

    private void seedNotifications(Organization organization, Map<String, Branch> branches, Instant now,
                                   Long firstPaidInvoiceId, Medicine lowStockMedicine) {
        if (notificationRepository.count() > 0) {
            log.info("DemoDataSeeder section 5: notifications already present, skipped");
            return;
        }
        record NotifSpec(String email, NotificationType type, String title, String message,
                         String branchCode, boolean read, String entityType, Long entityId) {}
        Long lowStockId = lowStockMedicine != null ? lowStockMedicine.getId() : null;
        List<NotifSpec> specs = List.of(
                new NotifSpec("pharmacist@mederp.dev", NotificationType.LOW_STOCK,
                        "Low stock: Metformin 500mg",
                        "Metformin 500mg at BR-NORTH is below its reorder level. Consider a purchase order.",
                        BR_NORTH, false, "medicine", lowStockId),
                new NotifSpec("pharmacist@mederp.dev", NotificationType.EXPIRY_WARNING,
                        "Batch expiring soon: Cetirizine 10mg",
                        "A Cetirizine 10mg batch at BR-NORTH expires within 30 days.",
                        BR_NORTH, false, null, null),
                new NotifSpec("labtech@mederp.dev", NotificationType.LAB_RESULT_RELEASED,
                        "Lab result released",
                        "A verified laboratory result has been released for review.",
                        BR_NORTH, false, null, null),
                new NotifSpec("branchadmin@mederp.dev", NotificationType.APPOINTMENT_BOOKED,
                        "New appointment booked",
                        "A new appointment has been booked at BR-NORTH.",
                        BR_NORTH, false, null, null),
                new NotifSpec("inventory@mederp.dev", NotificationType.LOW_STOCK,
                        "Low stock: Insulin Glargine",
                        "Insulin Glargine at BR-NORTH is below its reorder level.",
                        BR_NORTH, true, "medicine", lowStockId),
                new NotifSpec("inventory@mederp.dev", NotificationType.EXPIRY_WARNING,
                        "Expiry warning at BR-EAST",
                        "A medicine batch at BR-EAST is approaching its expiry date.",
                        BR_EAST, true, null, null),
                new NotifSpec("branchadmin@mederp.dev", NotificationType.PAYMENT_RECORDED,
                        "Payment recorded",
                        "A payment has been recorded against a BR-NORTH invoice.",
                        BR_NORTH, true, "invoice", firstPaidInvoiceId),
                new NotifSpec("labtech@mederp.dev", NotificationType.LAB_RESULT_RELEASED,
                        "Lab result released at BR-EAST",
                        "A verified laboratory result has been released at BR-EAST.",
                        BR_EAST, true, null, null)
        );

        int created = 0;
        for (int i = 0; i < specs.size(); i++) {
            NotifSpec spec = specs.get(i);
            Optional<User> user = userRepository.findByEmailIgnoreCase(spec.email());
            if (user.isEmpty()) {
                continue;
            }
            Branch branch = branches.get(spec.branchCode());
            Notification notification = new Notification();
            notification.setOrganizationId(organization.getId());
            notification.setBranchId(branch != null ? branch.getId() : null);
            notification.setRecipientUserId(user.get().getId());
            notification.setType(spec.type());
            notification.setTitle(spec.title());
            notification.setMessage(spec.message());
            notification.setEntityType(spec.entityType());
            notification.setEntityId(spec.entityId());
            notification.setReadAt(spec.read()
                    ? now.minus(Duration.ofDays(1 + (i % 3))).minus(Duration.ofHours(i))
                    : null);
            notificationRepository.save(notification);
            created++;
        }
        if (created == 0) {
            log.info("DemoDataSeeder section 5: notifications skipped, none of the demo users are present");
        } else {
            log.info("DemoDataSeeder section 5: seeded {} notifications (half read, half unread)", created);
        }
    }

    // ------------------------------------------------------------------ helpers

    private Map<Long, Map<Long, List<MedicineBatch>>> loadBatchesByBranch() {
        List<MedicineBatch> batches = new ArrayList<>(medicineBatchRepository.findAll());
        batches.sort(Comparator.comparing(MedicineBatch::getExpiryDate)
                .thenComparing(MedicineBatch::getId, Comparator.nullsLast(Long::compareTo)));
        Map<Long, Map<Long, List<MedicineBatch>>> byBranch = new HashMap<>();
        for (MedicineBatch batch : batches) {
            if (batch.getBranch() == null || batch.getMedicine() == null) {
                continue;
            }
            byBranch.computeIfAbsent(batch.getBranch().getId(), k -> new HashMap<>())
                    .computeIfAbsent(batch.getMedicine().getId(), k -> new ArrayList<>())
                    .add(batch);
        }
        return byBranch;
    }

    private MedicineBatch firstBatch(Map<Long, Map<Long, List<MedicineBatch>>> batchesByBranch,
                                     Long branchId, Medicine medicine) {
        if (medicine == null || branchId == null) {
            return null;
        }
        List<MedicineBatch> batches = batchesByBranch.getOrDefault(branchId, Map.of())
                .get(medicine.getId());
        return batches == null || batches.isEmpty() ? null : batches.get(0);
    }

    private MedicineBatch batchByNumber(Map<Long, Map<Long, List<MedicineBatch>>> batchesByBranch,
                                        Long branchId, Long medicineId, String batchNumber) {
        List<MedicineBatch> batches = batchesByBranch.getOrDefault(branchId, Map.of()).get(medicineId);
        if (batches == null) {
            return null;
        }
        return batches.stream()
                .filter(b -> batchNumber.equals(b.getBatchNumber()))
                .findFirst().orElse(null);
    }

    private Map<String, Medicine> medicineByName(List<Medicine> medicines) {
        Map<String, Medicine> byName = new HashMap<>();
        for (Medicine medicine : medicines) {
            byName.put(medicine.getName(), medicine);
        }
        return byName;
    }

    private Medicine medicineByName(List<Medicine> medicines, String name) {
        return medicines.stream().filter(m -> name.equals(m.getName())).findFirst().orElse(null);
    }

    private BigDecimal templatePrice(String medicineName) {
        return MEDICINES.stream()
                .filter(t -> t.name().equals(medicineName))
                .map(MedTemplate::purchasePrice)
                .findFirst()
                .orElse(new BigDecimal("1.00"));
    }

    private Long userIdByEmail(String email) {
        return userRepository.findByEmailIgnoreCase(email).map(User::getId).orElse(null);
    }

    private Long firstUserId(String... emails) {
        for (String email : emails) {
            Long id = userIdByEmail(email);
            if (id != null) {
                return id;
            }
        }
        return null;
    }

    private static BigDecimal money(BigDecimal value) {
        return value == null ? BigDecimal.ZERO.setScale(2) : value.setScale(2, RoundingMode.HALF_UP);
    }
}
