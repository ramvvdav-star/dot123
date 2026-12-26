import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyAuthErrorMessage,
  isNotificationVisibleToUser,
} from '../src/services/privacyAndAuthHelpers.ts';
import {
  validateUnifiedAdmission,
  type UnifiedAdmissionDraft,
} from '../src/services/erpWorkflowsEngine.ts';

test('Notification privacy: targeted notice is hidden from other users with the same role', () => {
  const targetedToParentA = {
    target_role: 'parent',
    target_user_id: 'par-101',
  };

  assert.equal(
    isNotificationVisibleToUser(targetedToParentA, {
      role: 'parent',
      userId: 'auth-par-202',
      linkedEntityId: 'par-202',
    }),
    false
  );

  assert.equal(
    isNotificationVisibleToUser(targetedToParentA, {
      role: 'parent',
      userId: 'auth-par-101',
      linkedEntityId: 'par-101',
    }),
    true
  );

  const targetedToAuthUser = {
    target_role: 'student',
    target_user_id: 'auth-stu-42',
  };

  assert.equal(
    isNotificationVisibleToUser(targetedToAuthUser, {
      role: 'student',
      userId: 'auth-stu-99',
      linkedEntityId: 'stu-99',
    }),
    false
  );

  assert.equal(
    isNotificationVisibleToUser(targetedToAuthUser, {
      role: 'student',
      userId: 'auth-stu-42',
      linkedEntityId: 'stu-42',
    }),
    true
  );
});

test('Notification privacy: admins can inspect targeted alerts while broadcasts respect role', () => {
  const targetedNotice = {
    target_role: 'parent',
    target_user_id: 'par-101',
  };

  assert.equal(
    isNotificationVisibleToUser(targetedNotice, {
      role: 'admin',
      userId: 'auth-admin',
      linkedEntityId: 'adm-1',
    }),
    true
  );
  assert.equal(
    isNotificationVisibleToUser(targetedNotice, {
      role: 'super_admin',
      userId: 'auth-sa',
      linkedEntityId: 'sa-1',
    }),
    true
  );

  const roleBroadcast = { target_role: 'teacher', target_user_id: null };
  assert.equal(
    isNotificationVisibleToUser(roleBroadcast, { role: 'teacher', userId: 'auth-tch-1' }),
    true
  );
  assert.equal(
    isNotificationVisibleToUser(roleBroadcast, { role: 'parent', userId: 'auth-par-1' }),
    false
  );

  const allBroadcast = { target_role: 'all', target_user_id: '   ' };
  assert.equal(
    isNotificationVisibleToUser(allBroadcast, { role: 'student', userId: 'auth-stu-1' }),
    true
  );
});

test('Auth error classifier distinguishes suspended, unlinked, access denied, and credentials', () => {
  assert.equal(
    classifyAuthErrorMessage('Your account has been suspended by administration.'),
    'suspended'
  );
  assert.equal(
    classifyAuthErrorMessage('Student record has been withdrawn.'),
    'suspended'
  );
  assert.equal(
    classifyAuthErrorMessage('This login is not linked to an active parent profile.'),
    'unlinked'
  );
  assert.equal(
    classifyAuthErrorMessage('Access denied for this portal workspace.'),
    'access_denied'
  );
  assert.equal(
    classifyAuthErrorMessage('Invalid login credentials'),
    'invalid_credentials'
  );
  assert.equal(
    classifyAuthErrorMessage('Network timeout while reaching server'),
    'generic'
  );
});

test('Unified admission validation rejects empty defaults without fabricated values', () => {
  const emptyDraft: UnifiedAdmissionDraft = {
    admissionNumber: 'RIS-2026-0999',
    fullName: '',
    dateOfBirth: '',
    gender: 'Male',
    classId: '',
    sectionId: '',
    rollNumber: '',
    phone: '',
    email: '',
    address: '',
    bloodGroup: '',
    photoUrl: '',
    guardianName: '',
    guardianPhone: '',
    guardianEmail: '',
    guardianRelation: 'Father',
    existingParentId: null,
    createStudentLogin: true,
    createParentLogin: true,
    rfidCardUid: '',
    deferRfid: true,
    transportRouteId: null,
    transportStopId: null,
    assignClassFees: true,
  };

  const result = validateUnifiedAdmission(emptyDraft, [], []);
  assert.equal(result.valid, false);
  assert.ok(result.errors.length >= 3);
});
