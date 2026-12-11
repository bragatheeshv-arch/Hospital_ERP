package com.medicalerp.user.repository;

import com.medicalerp.user.entity.User;
import com.medicalerp.user.entity.UserBranchAssignment;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.JoinType;
import jakarta.persistence.criteria.Path;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import org.springframework.data.jpa.domain.Specification;

import java.util.Collection;
import java.util.List;

/**
 * Reusable JPA Specifications for user search. Branch visibility is expressed
 * as "home branch OR an active branch assignment" so both access paths are
 * honoured in one predicate.
 */
public final class UserSpecifications {
    private UserSpecifications() {}

    public static Specification<User> inOrganization(Long organizationId) {
        return (root, query, cb) -> organizationId == null
                ? cb.conjunction()
                : cb.equal(root.get("organization").get("id"), organizationId);
    }

    public static Specification<User> search(String term) {
        String needle = term == null ? "" : term.trim().toLowerCase(java.util.Locale.ROOT);
        if (needle.isEmpty()) {
            return (root, query, cb) -> cb.conjunction();
        }
        String like = "%" + needle + "%";
        return (root, query, cb) -> cb.or(
                cb.like(cb.lower(root.get("email")), like),
                cb.like(cb.lower(root.get("fullName")), like)
        );
    }

    /** Home branch equals the requested branch, or an active assignment to it. */
    public static Specification<User> inBranch(Long branchId) {
        if (branchId == null) {
            return (root, query, cb) -> cb.conjunction();
        }
        return (root, query, cb) -> {
            Subquery<Long> assigned = query.subquery(Long.class);
            Root<UserBranchAssignment> assignment = assigned.from(UserBranchAssignment.class);
            Path<Long> assignedUserId = assignment.get("user").get("id");
            assigned.select(assignedUserId)
                    .where(cb.equal(assignment.get("branch").get("id"), branchId),
                            cb.isTrue(assignment.get("active")));
            return cb.or(
                    cb.equal(root.get("homeBranch").get("id"), branchId),
                    root.get("id").in(assigned)
            );
        };
    }

    /** Home branch in the set, or an active assignment to any branch in the set. */
    public static Specification<User> inAnyBranch(Collection<Long> branchIds) {
        if (branchIds == null) {
            return (root, query, cb) -> cb.conjunction();
        }
        List<Long> ids = List.copyOf(branchIds);
        if (ids.isEmpty()) {
            return (root, query, cb) -> cb.disjunction();
        }
        return (root, query, cb) -> {
            Subquery<Long> assigned = query.subquery(Long.class);
            Root<UserBranchAssignment> assignment = assigned.from(UserBranchAssignment.class);
            Path<Long> assignedUserId = assignment.get("user").get("id");
            assigned.select(assignedUserId)
                    .where(assignment.get("branch").get("id").in(ids),
                            cb.isTrue(assignment.get("active")));
            return cb.or(
                    root.get("homeBranch").get("id").in(ids),
                    root.get("id").in(assigned)
            );
        };
    }

    public static Specification<User> hasRole(String roleCode) {
        String code = roleCode == null ? "" : roleCode.trim().toUpperCase(java.util.Locale.ROOT);
        if (code.isEmpty()) {
            return (root, query, cb) -> cb.conjunction();
        }
        return (root, query, cb) -> {
            Join<User, ?> roles = root.join("roles", JoinType.INNER);
            return cb.equal(roles.get("code"), code);
        };
    }
}
