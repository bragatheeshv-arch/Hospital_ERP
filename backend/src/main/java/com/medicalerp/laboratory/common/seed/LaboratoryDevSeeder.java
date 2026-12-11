package com.medicalerp.laboratory.common.seed;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.common.seed.DevSeedStep;
import com.medicalerp.laboratory.entity.LabItemFlag;
import com.medicalerp.laboratory.entity.LabRequest;
import com.medicalerp.laboratory.entity.LabRequestItem;
import com.medicalerp.laboratory.entity.LabStatus;
import com.medicalerp.laboratory.entity.LabTest;
import com.medicalerp.laboratory.repository.LabRequestItemRepository;
import com.medicalerp.laboratory.repository.LabRequestRepository;
import com.medicalerp.laboratory.repository.LabTestRepository;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * Dev-only laboratory seed. Idempotent: the catalog is created once and the
 * whole step is skipped on later startups. Requests are created only when the
 * clinical lanes have already seeded enough patients and consultations, and
 * are linked to them by native id lookups alone.
 */
@Component
@Profile("dev")
@Order(40)
public class LaboratoryDevSeeder implements DevSeedStep {

    private static final Logger log = LoggerFactory.getLogger(LaboratoryDevSeeder.class);
    private static final DateTimeFormatter DATE = DateTimeFormatter.BASIC_ISO_DATE;

    private static final LabStatus[] REQUEST_STATUSES = {
            LabStatus.RELEASED,
            LabStatus.VERIFIED,
            LabStatus.COMPLETED,
            LabStatus.PROCESSING,
            LabStatus.SAMPLE_COLLECTED,
            LabStatus.REQUESTED,
            LabStatus.CANCELLED,
            LabStatus.RELEASED,
            LabStatus.COMPLETED,
            LabStatus.PROCESSING,
            LabStatus.REQUESTED,
            LabStatus.VERIFIED
    };

    private final LabTestRepository labTestRepository;
    private final LabRequestRepository labRequestRepository;
    private final LabRequestItemRepository labRequestItemRepository;
    private final OrganizationRepository organizationRepository;
    private final BranchRepository branchRepository;
    private final UserRepository userRepository;
    private final EntityManager entityManager;

    public LaboratoryDevSeeder(LabTestRepository labTestRepository,
                               LabRequestRepository labRequestRepository,
                               LabRequestItemRepository labRequestItemRepository,
                               OrganizationRepository organizationRepository,
                               BranchRepository branchRepository,
                               UserRepository userRepository,
                               EntityManager entityManager) {
        this.labTestRepository = labTestRepository;
        this.labRequestRepository = labRequestRepository;
        this.labRequestItemRepository = labRequestItemRepository;
        this.organizationRepository = organizationRepository;
        this.branchRepository = branchRepository;
        this.userRepository = userRepository;
        this.entityManager = entityManager;
    }

    @Override
    public void seed() {
        if (labTestRepository.count() > 0) {
            return;
        }
        Organization organization = organizationRepository.findByCode("MHG").orElse(null);
        if (organization == null) {
            log.info("Laboratory seed skipped: organization MHG is not present");
            return;
        }
        List<Branch> branches = branchRepository.findByOrganizationIdOrderByNameAsc(organization.getId());
        if (branches.isEmpty()) {
            log.info("Laboratory seed skipped: organization MHG has no branches");
            return;
        }

        Map<String, LabTest> catalog = seedCatalog(organization);
        if (!prerequisitesMet()) {
            log.info("Laboratory seed created {} catalog tests; patient/consultation prerequisites not met",
                    catalog.size());
            return;
        }
        int created = seedRequests(organization, branches, catalog);
        log.info("Laboratory seed created {} catalog tests and {} requests", catalog.size(), created);
    }

    private Map<String, LabTest> seedCatalog(Organization organization) {
        List<LabTest> catalog = List.of(
                test(organization, "CBC", "Complete Blood Count", "Hematology",
                        "10^9/L", "4.0-11.0", "12.50"),
                test(organization, "HBA1C", "HbA1c", "Endocrinology",
                        "%", "4.0-5.6", "18.00"),
                test(organization, "LIPID", "Lipid Panel", "Chemistry",
                        "mg/dL", "<200 total cholesterol", "24.00"),
                test(organization, "TSH", "Thyroid Stimulating Hormone", "Endocrinology",
                        "mIU/L", "0.4-4.0", "21.00"),
                test(organization, "CREA", "Creatinine", "Chemistry",
                        "mg/dL", "0.6-1.2", "10.00"),
                test(organization, "ALT", "Alanine Aminotransferase", "Chemistry",
                        "U/L", "7-56", "9.50"),
                test(organization, "AST", "Aspartate Aminotransferase", "Chemistry",
                        "U/L", "10-40", "9.50"),
                test(organization, "UA", "Urinalysis", "Urinalysis",
                        null, "Negative", "8.00"),
                test(organization, "VITD", "Vitamin D 25-Hydroxy", "Endocrinology",
                        "ng/mL", "30-100", "32.00"),
                test(organization, "CRP", "C-Reactive Protein", "Immunology",
                        "mg/L", "<5", "14.00"),
                test(organization, "ELEC", "Electrolytes Panel", "Chemistry",
                        "mmol/L", "135-145", "15.00"),
                test(organization, "GLU_FAST", "Glucose Fasting", "Chemistry",
                        "mg/dL", "70-99", "7.50"));

        List<LabTest> saved = labTestRepository.saveAll(catalog);
        Map<String, LabTest> byCode = new LinkedHashMap<>();
        for (LabTest labTest : saved) {
            byCode.put(labTest.getCode(), labTest);
        }
        return byCode;
    }

    private LabTest test(Organization organization, String code, String name, String category,
                         String unit, String referenceRange, String price) {
        LabTest labTest = new LabTest();
        labTest.setOrganization(organization);
        labTest.setBranch(null);
        labTest.setCode(code);
        labTest.setName(name);
        labTest.setCategory(category);
        labTest.setUnit(unit);
        labTest.setReferenceRange(referenceRange);
        labTest.setPrice(new BigDecimal(price));
        labTest.setActive(true);
        return labTest;
    }

    private boolean prerequisitesMet() {
        if (!tableExists("patients") || !tableExists("consultations")) {
            return false;
        }
        return countRows("patients") >= 4 && countRows("consultations") >= 2;
    }

    private boolean tableExists(String table) {
        Number count = (Number) entityManager.createNativeQuery(
                        "SELECT COUNT(*) FROM information_schema.tables "
                                + "WHERE table_schema = DATABASE() AND table_name = :table")
                .setParameter("table", table)
                .getSingleResult();
        return count != null && count.longValue() > 0;
    }

    private long countRows(String table) {
        Number count = (Number) entityManager.createNativeQuery("SELECT COUNT(*) FROM " + table)
                .getSingleResult();
        return count == null ? 0 : count.longValue();
    }

    private int seedRequests(Organization organization, List<Branch> branches,
                             Map<String, LabTest> catalogByCode) {
        List<PatientRef> patients = patientRows();
        if (patients.size() < 4) {
            return 0;
        }
        List<LabTest> catalog = new ArrayList<>(catalogByCode.values());
        Map<Long, Branch> branchesById = branches.stream()
                .collect(Collectors.toMap(Branch::getId, branch -> branch));

        User doctorNorth = userRepository.findByEmailIgnoreCase("doctor@mederp.dev").orElse(null);
        User doctorEast = userRepository.findByEmailIgnoreCase("doctor.east@mederp.dev").orElse(null);
        User technician = userRepository.findByEmailIgnoreCase("labtech@mederp.dev").orElse(null);
        User manager = userRepository.findByEmailIgnoreCase("labmanager@mederp.dev").orElse(null);

        Instant now = Instant.now();
        Map<Long, Integer> sequences = new HashMap<>();
        int created = 0;

        for (int i = 0; i < REQUEST_STATUSES.length; i++) {
            LabStatus status = REQUEST_STATUSES[i];
            PatientRef patient = patients.get(i % patients.size());
            Branch branch = patient.branchId() == null ? null : branchesById.get(patient.branchId());
            if (branch == null) {
                branch = branches.get(i % branches.size());
            }
            User doctor = doctorFor(branch, doctorNorth, doctorEast);
            if (doctor == null) {
                continue;
            }

            Instant requestedAt = now
                    .minus(Duration.ofDays(1 + (i % 9)))
                    .minus(Duration.ofHours(i));
            String requestNumber = requestNumber(branch, sequences);

            boolean hasResults = status == LabStatus.COMPLETED
                    || status == LabStatus.VERIFIED
                    || status == LabStatus.RELEASED;
            boolean partialResults = status == LabStatus.PROCESSING;

            LabRequest request = new LabRequest();
            request.setOrganization(organization);
            request.setBranch(branch);
            request.setPatientId(patient.id());
            request.setDoctorId(doctor.getId());
            request.setRequestNumber(requestNumber);
            request.setStatus(status);
            request.setRequestedAt(requestedAt);
            request.setAssignedTechnicianId(technician != null && i % 3 != 0 ? technician.getId() : null);

            if (status != LabStatus.REQUESTED) {
                request.setSampleCollectedAt(requestedAt.plus(Duration.ofHours(2)));
            }
            if (hasResults) {
                request.setCompletedAt(requestedAt.plus(Duration.ofDays(1)));
            }
            if (status == LabStatus.VERIFIED || status == LabStatus.RELEASED) {
                request.setVerifiedAt(requestedAt.plus(Duration.ofDays(1)).plus(Duration.ofHours(2)));
                request.setVerifiedBy(approver(manager, technician, doctor));
            }
            if (status == LabStatus.RELEASED) {
                request.setReleasedAt(requestedAt.plus(Duration.ofDays(1)).plus(Duration.ofHours(4)));
                request.setReleasedBy(approver(manager, technician, doctor));
            }
            if (status == LabStatus.CANCELLED) {
                request.setNotes("Cancelled: duplicate requisition");
            }
            request = labRequestRepository.saveAndFlush(request);

            List<LabRequestItem> items = new ArrayList<>();
            for (int k = 0; k < 3; k++) {
                LabTest labTest = catalog.get((i * 3 + k) % catalog.size());
                LabRequestItem item = new LabRequestItem();
                item.setLabRequest(request);
                item.setLabTest(labTest);
                item.setReferenceRange(labTest.getReferenceRange());

                if (hasResults || (partialResults && k == 0)) {
                    ResultValue result = resultFor(labTest.getCode(), i);
                    item.setResultValue(result.value());
                    item.setResultUnit(result.unit());
                    item.setReferenceRange(result.referenceRange());
                    item.setFlag(result.flag());
                    item.setResultEnteredBy(technician != null ? technician.getId() : doctor.getId());
                    item.setResultEnteredAt(requestedAt.plus(Duration.ofHours(6 + k)));
                    item.setStatus(LabStatus.COMPLETED);
                } else if (status == LabStatus.CANCELLED) {
                    item.setStatus(LabStatus.CANCELLED);
                } else {
                    item.setStatus(LabStatus.REQUESTED);
                }
                items.add(item);
            }
            labRequestItemRepository.saveAll(items);
            created++;
        }
        return created;
    }

    private List<PatientRef> patientRows() {
        @SuppressWarnings("unchecked")
        List<Object[]> rows = entityManager
                .createNativeQuery("SELECT id, branch_id FROM patients ORDER BY id")
                .getResultList();
        List<PatientRef> patients = new ArrayList<>();
        for (Object[] row : rows) {
            Long id = row[0] == null ? null : ((Number) row[0]).longValue();
            Long branchId = row[1] == null ? null : ((Number) row[1]).longValue();
            if (id != null) {
                patients.add(new PatientRef(id, branchId));
            }
        }
        return patients;
    }

    private String requestNumber(Branch branch, Map<Long, Integer> sequences) {
        int sequence = sequences.merge(branch.getId(), 1, Integer::sum);
        return "LAB-" + branch.getCode() + "-" + LocalDate.now().format(DATE) + "-"
                + String.format(Locale.ROOT, "%04d", sequence);
    }

    private User doctorFor(Branch branch, User doctorNorth, User doctorEast) {
        if ("BR-EAST".equals(branch.getCode()) && doctorEast != null) {
            return doctorEast;
        }
        if (doctorNorth != null) {
            return doctorNorth;
        }
        return doctorEast;
    }

    private Long approver(User manager, User technician, User doctor) {
        if (manager != null) {
            return manager.getId();
        }
        if (technician != null) {
            return technician.getId();
        }
        return doctor.getId();
    }

    private ResultValue resultFor(String code, int requestIndex) {
        if ("CRP".equals(code) && requestIndex % 4 == 1) {
            return new ResultValue("48.0", "mg/L", "<5", LabItemFlag.CRITICAL);
        }
        return switch (code) {
            case "CBC" -> new ResultValue("7.2", "10^9/L", "4.0-11.0", LabItemFlag.NORMAL);
            case "HBA1C" -> new ResultValue("5.4", "%", "4.0-5.6", LabItemFlag.NORMAL);
            case "LIPID" -> new ResultValue("186", "mg/dL", "<200", LabItemFlag.NORMAL);
            case "TSH" -> new ResultValue("2.1", "mIU/L", "0.4-4.0", LabItemFlag.NORMAL);
            case "CREA" -> new ResultValue("1.4", "mg/dL", "0.6-1.2", LabItemFlag.HIGH);
            case "ALT" -> new ResultValue("32", "U/L", "7-56", LabItemFlag.NORMAL);
            case "AST" -> new ResultValue("28", "U/L", "10-40", LabItemFlag.NORMAL);
            case "UA" -> new ResultValue("Negative", null, "Negative", LabItemFlag.NORMAL);
            case "VITD" -> new ResultValue("18", "ng/mL", "30-100", LabItemFlag.LOW);
            case "CRP" -> new ResultValue("12.5", "mg/L", "<5", LabItemFlag.HIGH);
            case "ELEC" -> new ResultValue("139", "mmol/L", "135-145", LabItemFlag.NORMAL);
            case "GLU_FAST" -> new ResultValue("104", "mg/dL", "70-99", LabItemFlag.HIGH);
            default -> new ResultValue("Normal", null, "Normal", LabItemFlag.NORMAL);
        };
    }

    private record PatientRef(Long id, Long branchId) {}

    private record ResultValue(String value, String unit, String referenceRange, LabItemFlag flag) {}
}
