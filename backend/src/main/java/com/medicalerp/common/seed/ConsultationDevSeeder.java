package com.medicalerp.common.seed;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.branch.repository.BranchRepository;
import com.medicalerp.consultation.entity.Consultation;
import com.medicalerp.consultation.entity.ConsultationStatus;
import com.medicalerp.consultation.entity.Diagnosis;
import com.medicalerp.consultation.entity.Prescription;
import com.medicalerp.consultation.entity.PrescriptionItem;
import com.medicalerp.consultation.entity.PrescriptionStatus;
import com.medicalerp.consultation.repository.ConsultationRepository;
import com.medicalerp.consultation.repository.DiagnosisRepository;
import com.medicalerp.consultation.repository.PrescriptionItemRepository;
import com.medicalerp.consultation.repository.PrescriptionRepository;
import com.medicalerp.organization.entity.Organization;
import com.medicalerp.organization.repository.OrganizationRepository;
import com.medicalerp.user.entity.User;
import com.medicalerp.user.repository.UserRepository;
import jakarta.persistence.EntityManager;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.annotation.Order;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

/**
 * Development seed for consultations, diagnoses and prescriptions.
 *
 * <p>Patient and doctor ids belong to the V3 lane and may not be known when
 * this class is written, so they are read from the database at seed time.
 * When fewer than four patients exist the step logs and returns — it never
 * fabricates ids and never swallows a failed insert.</p>
 */
@Component
@Profile("dev")
@Order(30)
public class ConsultationDevSeeder implements DevSeedStep {

    private static final Logger log = LoggerFactory.getLogger(ConsultationDevSeeder.class);
    private static final int CONSULTATION_COUNT = 8;

    private static final String[] SYMPTOMS = {
            "Persistent dry cough and low-grade fever for four days",
            "Recurring frontal headaches with light sensitivity",
            "Epigastric burning after meals, occasional nausea",
            "Lower back stiffness after prolonged sitting",
            "Fatigue, increased thirst and frequent urination",
            "Sore throat, nasal congestion and sneezing",
            "Dizziness on standing and palpitations",
            "Right knee pain aggravated by stairs"
    };

    private static final String[] CLINICAL_NOTES = {
            "Chest clear on auscultation. No signs of respiratory distress. Advised hydration and rest.",
            "Neurological examination unremarkable. Triggered by screen time and skipped meals.",
            "Abdomen soft, mild epigastric tenderness. No guarding or rebound.",
            "Paravertebral muscle spasm on the left. Straight-leg raise negative bilaterally.",
            "Random capillary glucose elevated in triage. Reviewed diet and medication adherence.",
            "Pharynx mildly erythematous. No exudate. Cervical nodes small and mobile.",
            "Blood pressure recorded 148/92 seated, 138/86 after five minutes rest.",
            "Mild effusion, no locking. Range of motion limited by pain at terminal flexion."
    };

    private static final SeedDiagnosis[] DIAGNOSES = {
            new SeedDiagnosis("J06.9", "Acute upper respiratory infection, unspecified"),
            new SeedDiagnosis("I10", "Essential (primary) hypertension"),
            new SeedDiagnosis("E11.9", "Type 2 diabetes mellitus without complications"),
            new SeedDiagnosis("K30", "Functional dyspepsia"),
            new SeedDiagnosis("M54.5", "Low back pain"),
            new SeedDiagnosis("G43.9", "Migraine, unspecified"),
            new SeedDiagnosis("M17.9", "Osteoarthritis of knee, unspecified"),
            new SeedDiagnosis("R42", "Dizziness and giddiness")
    };

    private static final SeedMedication[] MEDICATIONS = {
            new SeedMedication("Amoxicillin 500 mg", "500 mg", "Three times daily", 7, 21,
                    "Complete the full course even if symptoms improve"),
            new SeedMedication("Paracetamol 500 mg", "500 mg", "Every 8 hours as needed", 5, 15,
                    "Do not exceed 3000 mg in 24 hours"),
            new SeedMedication("Metformin 500 mg", "500 mg", "Twice daily with meals", 30, 60,
                    "Report persistent gastrointestinal upset"),
            new SeedMedication("Omeprazole 20 mg", "20 mg", "Once daily before breakfast", 14, 14,
                    "Take 30 minutes before food"),
            new SeedMedication("Ibuprofen 400 mg", "400 mg", "Three times daily after food", 5, 15,
                    "Stop if stomach pain or black stools occur")
    };

    private final ConsultationRepository consultationRepository;
    private final DiagnosisRepository diagnosisRepository;
    private final PrescriptionRepository prescriptionRepository;
    private final PrescriptionItemRepository prescriptionItemRepository;
    private final OrganizationRepository organizationRepository;
    private final BranchRepository branchRepository;
    private final UserRepository userRepository;
    private final EntityManager entityManager;

    public ConsultationDevSeeder(ConsultationRepository consultationRepository,
                                 DiagnosisRepository diagnosisRepository,
                                 PrescriptionRepository prescriptionRepository,
                                 PrescriptionItemRepository prescriptionItemRepository,
                                 OrganizationRepository organizationRepository,
                                 BranchRepository branchRepository,
                                 UserRepository userRepository,
                                 EntityManager entityManager) {
        this.consultationRepository = consultationRepository;
        this.diagnosisRepository = diagnosisRepository;
        this.prescriptionRepository = prescriptionRepository;
        this.prescriptionItemRepository = prescriptionItemRepository;
        this.organizationRepository = organizationRepository;
        this.branchRepository = branchRepository;
        this.userRepository = userRepository;
        this.entityManager = entityManager;
    }

    @Override
    @Transactional
    public void seed() {
        if (consultationRepository.count() > 0) {
            return;
        }

        List<Long> patientIds = idsFrom("patients");
        if (patientIds.size() < 4) {
            log.info("Consultation seed skipped: {} patient row(s) available, need at least 4", patientIds.size());
            return;
        }
        List<Long> doctorIds = idsFrom("doctors");
        if (doctorIds.isEmpty()) {
            log.info("Consultation seed skipped: no doctor rows available");
            return;
        }

        Optional<Organization> organization = organizationRepository.findByCode("MHG");
        if (organization.isEmpty()) {
            log.info("Consultation seed skipped: organization MHG is not present");
            return;
        }
        Long organizationId = organization.get().getId();
        List<Branch> branches = branchRepository.findByOrganizationIdOrderByNameAsc(organizationId);
        if (branches.isEmpty()) {
            log.info("Consultation seed skipped: no branches for organization MHG");
            return;
        }

        Long finalizedBy = userRepository.findByEmailIgnoreCase("doctor@mederp.dev")
                .map(User::getId)
                .orElse(doctorIds.get(0));

        List<Long> seedPatients = patientIds.subList(0, Math.min(patientIds.size(), 6));
        List<Long> seedDoctors = doctorIds.subList(0, Math.min(doctorIds.size(), 6));

        List<Consultation> finalized = new ArrayList<>();
        int diagnosisTotal = 0;

        for (int i = 0; i < CONSULTATION_COUNT; i++) {
            boolean isFinal = i >= CONSULTATION_COUNT / 2;
            Consultation consultation = new Consultation();
            consultation.setOrganizationId(organizationId);
            consultation.setBranchId(branches.get(i % branches.size()).getId());
            consultation.setPatientId(seedPatients.get(i % seedPatients.size()));
            consultation.setDoctorId(seedDoctors.get(i % seedDoctors.size()));
            consultation.setStatus(isFinal ? ConsultationStatus.FINALIZED : ConsultationStatus.DRAFT);
            consultation.setSymptoms(SYMPTOMS[i]);
            consultation.setClinicalNotes(CLINICAL_NOTES[i]);
            consultation.setDiagnosisSummary(DIAGNOSES[i % DIAGNOSES.length].description());
            if (isFinal) {
                consultation.setFollowUpDate(LocalDate.now().plusDays(7L + i));
                consultation.setFinalizedAt(Instant.now().minus(Duration.ofDays(CONSULTATION_COUNT - i)));
                consultation.setFinalizedBy(finalizedBy);
            }
            consultation = consultationRepository.save(consultation);

            int diagnosisCount = (i % 3) + 1;
            for (int d = 0; d < diagnosisCount; d++) {
                SeedDiagnosis template = DIAGNOSES[(i + d) % DIAGNOSES.length];
                Diagnosis diagnosis = new Diagnosis();
                diagnosis.setOrganizationId(organizationId);
                diagnosis.setBranchId(consultation.getBranchId());
                diagnosis.setConsultationId(consultation.getId());
                diagnosis.setCode(template.code());
                diagnosis.setDescription(template.description());
                diagnosis.setPrimaryDiagnosis(d == 0);
                diagnosisRepository.save(diagnosis);
                diagnosisTotal++;
            }

            if (isFinal) {
                finalized.add(consultation);
            }
        }

        int prescriptionTotal = 0;
        for (int k = 0; k < 3 && k < finalized.size(); k++) {
            Consultation consultation = finalized.get(k);
            Prescription prescription = new Prescription();
            prescription.setOrganizationId(organizationId);
            prescription.setBranchId(consultation.getBranchId());
            prescription.setConsultationId(consultation.getId());
            prescription.setPatientId(consultation.getPatientId());
            prescription.setDoctorId(consultation.getDoctorId());
            prescription.setStatus(k == 1 ? PrescriptionStatus.DRAFT : PrescriptionStatus.ISSUED);
            prescription.setNotes(k == 1
                    ? "Draft awaiting physician review before issue"
                    : "Take with food; complete the full course");
            if (prescription.getStatus() == PrescriptionStatus.ISSUED) {
                prescription.setIssuedAt(consultation.getFinalizedAt().plusSeconds(1800));
            }
            prescription = prescriptionRepository.save(prescription);
            prescriptionTotal++;

            int itemCount = 2 + (k % 2);
            for (int n = 0; n < itemCount; n++) {
                SeedMedication template = MEDICATIONS[(k + n) % MEDICATIONS.length];
                PrescriptionItem item = new PrescriptionItem();
                item.setOrganizationId(organizationId);
                item.setBranchId(consultation.getBranchId());
                item.setPrescriptionId(prescription.getId());
                item.setMedicineName(template.name());
                item.setDosage(template.dosage());
                item.setFrequency(template.frequency());
                item.setDurationDays(template.durationDays());
                item.setQuantity(template.quantity());
                item.setInstructions(template.instructions());
                prescriptionItemRepository.save(item);
            }
        }

        log.info("Seeded {} consultations, {} diagnoses and {} prescriptions",
                CONSULTATION_COUNT, diagnosisTotal, prescriptionTotal);
    }

    /**
     * Reads surrogate keys from a V3-owned table through a fixed, literal
     * query. No values are hardcoded and no id is assumed to exist.
     */
    private List<Long> idsFrom(String table) {
        List<?> rows = entityManager.createNativeQuery("select id from " + table + " order by id").getResultList();
        List<Long> ids = new ArrayList<>(rows.size());
        for (Object row : rows) {
            if (row instanceof Number number) {
                ids.add(number.longValue());
            }
        }
        return ids;
    }

    private record SeedDiagnosis(String code, String description) {}

    private record SeedMedication(String name, String dosage, String frequency,
                                  int durationDays, int quantity, String instructions) {}
}
