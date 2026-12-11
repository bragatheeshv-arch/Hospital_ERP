package com.medicalerp.user.entity;

import com.medicalerp.branch.entity.Branch;
import com.medicalerp.common.persistence.BaseEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.ManyToOne;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;

/**
 * Explicit grant of one user to one branch. This table is the single source
 * of truth for branch-level authorization; it is never derived from client input.
 */
@Entity
@Table(name = "user_branch_assignments", uniqueConstraints =
        @UniqueConstraint(name = "uk_uba_user_branch", columnNames = {"user_id", "branch_id"}))
public class UserBranchAssignment extends BaseEntity {

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private User user;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "userId".
    @Column(name = "user_id", insertable = false, updatable = false)
    private Long userId;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "branch_id", nullable = false)
    private Branch branch;

    // Read-only mirror of the FK column above so Spring Data derived queries can resolve "branchId".
    @Column(name = "branch_id", insertable = false, updatable = false)
    private Long branchId;

    @Column(name = "assignment_role", length = 60)
    private String assignmentRole;

    @Column(name = "active", nullable = false)
    private boolean active = true;

    public User getUser() { return user; }
    public void setUser(User user) { this.user = user; }
    public Branch getBranch() { return branch; }
    public void setBranch(Branch branch) { this.branch = branch; }
    public String getAssignmentRole() { return assignmentRole; }
    public void setAssignmentRole(String assignmentRole) { this.assignmentRole = assignmentRole; }
    public boolean isActive() { return active; }
    public void setActive(boolean active) { this.active = active; }
}
