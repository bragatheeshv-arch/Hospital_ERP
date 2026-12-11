package com.medicalerp.user.repository;

import com.medicalerp.user.entity.UserBranchAssignment;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface UserBranchAssignmentRepository extends JpaRepository<UserBranchAssignment, Long> {

    @Query("select a from UserBranchAssignment a join fetch a.branch where a.user.id = :userId and a.active = true")
    List<UserBranchAssignment> findAllActiveByUserId(@Param("userId") Long userId);

    List<UserBranchAssignment> findByUserId(Long userId);

    boolean existsByUserIdAndBranchId(Long userId, Long branchId);
}
