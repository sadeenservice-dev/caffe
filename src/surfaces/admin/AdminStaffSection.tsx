import React, { useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { Dialog } from '../../components/Dialog';
import { Marker } from '../../components/Marker';
import { Numeral } from '../../components/Numeral';
import { Sheet } from '../../components/Sheet';
import { api, selectors, useAlbaState } from '../../data/api';
import {
  RosterDay,
  RosterShiftSlot,
  Staff,
  StaffId,
  StaffRole,
} from '../../domain/types';

const DAYS: RosterDay[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const SLOTS: Array<{ id: RosterShiftSlot; label: string; hours: string }> = [
  { id: 'MORNING', label: 'Morning', hours: '07:00–11:00' },
  { id: 'MIDDAY', label: 'Midday', hours: '11:00–15:00' },
  { id: 'AFTERNOON', label: 'Afternoon', hours: '15:00–19:00' },
];

export const AdminStaffSection: React.FC = () => {
  const state = useAlbaState();
  const [subTab, setSubTab] = useState<'STAFF' | 'ROSTER' | 'PERMISSIONS'>(
    'STAFF'
  );
  const [selectedDay, setSelectedDay] = useState<RosterDay>(() => {
    const cur = selectors.selectCurrentRosterSlot(state);
    return cur.weekday;
  });

  const currentSlot = useMemo(
    () => selectors.selectCurrentRosterSlot(state),
    [state]
  );
  const waitEst = useMemo(
    () => selectors.selectLiveWaitEstimate(state, false),
    [state]
  );
  const permissionsMatrix = useMemo(
    () => selectors.selectRolePermissionsMatrix(),
    []
  );

  // Staff edit & actions sheets
  const [rowActionStaff, setRowActionStaff] = useState<Staff | null>(null);
  const [deactivateConfirmStaff, setDeactivateConfirmStaff] =
    useState<Staff | null>(null);
  const [showAdvancedInEditor, setShowAdvancedInEditor] = useState(false);

  const [editingStaff, setEditingStaff] = useState<Staff | null>(null);
  const [isCreatingStaff, setIsCreatingStaff] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<StaffRole>('BARISTA');
  const [staffStation, setStaffStation] =
    useState<Staff['primaryStation']>('BAR');
  const [staffOnDuty, setStaffOnDuty] = useState(true);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeManagersCount = state.staff.filter(
    (s) => s.role === 'MANAGER' && s.isActive !== false
  ).length;
  const onDutyBaristasCount = state.staff.filter(
    (s) => s.role === 'BARISTA' && s.isOnDuty && s.isActive !== false
  ).length;

  const openCreateStaff = () => {
    setEditingStaff(null);
    setIsCreatingStaff(true);
    setShowAdvancedInEditor(false);
    setStaffName('');
    setStaffRole('BARISTA');
    setStaffStation('BAR');
    setStaffOnDuty(true);
    setErrorMsg(null);
  };

  const openEditStaff = (member: Staff) => {
    setEditingStaff(member);
    setIsCreatingStaff(false);
    setShowAdvancedInEditor(false);
    setStaffName(member.name);
    setStaffRole(member.role);
    setStaffStation(member.primaryStation);
    setStaffOnDuty(member.isOnDuty);
    setErrorMsg(null);
  };

  const handleSaveStaff = async () => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await api.upsertStaff({
      id: editingStaff?.id,
      name: staffName,
      role: staffRole,
      isOnDuty: staffOnDuty,
      isActive: editingStaff ? editingStaff.isActive !== false : true,
    });
    if (!res.ok) {
      setErrorMsg(res.error || 'Could not save staff member.');
      return;
    }
    setFeedbackMsg(
      editingStaff
        ? `Updated ${res.data?.name}.`
        : `Added ${res.data?.name} (${res.data?.role}).`
    );
    setEditingStaff(null);
    setIsCreatingStaff(false);
  };

  const handleConfirmDeactivate = async (member: Staff) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await api.deactivateStaff(member.id);
    if (!res.ok) {
      setErrorMsg(res.error || 'Cannot deactivate this staff member.');
      return;
    }
    setFeedbackMsg(`${member.name} marked inactive.`);
    setDeactivateConfirmStaff(null);
    setEditingStaff(null);
  };

  const handleReactivate = async (member: Staff) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await api.upsertStaff({
      id: member.id,
      name: member.name,
      role: member.role,
      isOnDuty: false,
      isActive: true,
    });
    if (res.ok) {
      setFeedbackMsg(`${member.name} reactivated.`);
    }
  };

  const handleResetPin = async (member: Staff) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    const res = await api.resetStaffPin(member.id);
    if (res.ok) {
      setFeedbackMsg(
        `New PIN set for ${member.name} (${
          res.data?.tempPin || 'new PIN'
        }) and logged.`
      );
    }
  };

  const handleToggleRosterAssignment = async (
    day: RosterDay,
    slot: RosterShiftSlot,
    staffId: StaffId
  ) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    const currentAssigned = state.weeklyRoster[day]?.[slot] || [];
    const exists = currentAssigned.includes(staffId);
    const nextAssigned = exists
      ? currentAssigned.filter((id) => id !== staffId)
      : [...currentAssigned, staffId];

    const res = await api.setRoster({
      weekday: day,
      slot,
      staffIds: nextAssigned,
    });
    if (res.ok) {
      if (day === currentSlot.weekday && slot === currentSlot.slot) {
        setFeedbackMsg(
          `Updated active ${day} ${slot} roster — live wait estimate recalculated.`
        );
      } else {
        setFeedbackMsg(`Updated ${day} ${slot} roster.`);
      }
    }
  };

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-4 rounded-[18px] bg-[var(--danger)]/12 text-[14px] text-[var(--danger)] font-medium">
          {errorMsg}
        </div>
      )}
      {feedbackMsg && (
        <div className="p-4 rounded-[18px] bg-[var(--brand-soft)] text-[14px] text-[var(--brand)] font-medium">
          {feedbackMsg}
        </div>
      )}

      {/* Hero Numeral Row */}
      <div className="rounded-[28px] bg-[var(--raised)] p-6 alba-e1 flex flex-wrap items-end justify-between gap-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Team members
            </span>
            <Numeral
              value={state.staff.length}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
          <div data-explain="roster-feeds-wait-estimate">
            <span className="text-[13px] text-[var(--muted)] block">
              Baristas on duty
            </span>
            <Numeral
              value={
                selectors.selectBaristasOnDutyCount(state) ||
                onDutyBaristasCount
              }
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Live wait estimate
            </span>
            <span className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block">
              {waitEst.formattedRange}
            </span>
          </div>
          <div>
            <span className="text-[13px] text-[var(--muted)] block">
              Active managers
            </span>
            <Numeral
              value={activeManagersCount}
              className="font-display font-semibold text-3xl text-[var(--ink)] mt-1 block"
            />
          </div>
        </div>

        <Button variant="primary" size="md" onClick={openCreateStaff}>
          + Add staff member
        </Button>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] pb-4">
        {(
          [
            { label: `Staff (${state.staff.length})`, id: 'STAFF' },
            {
              label: `Weekly roster (${currentSlot.weekday} · ${currentSlot.slot})`,
              id: 'ROSTER',
            },
            { label: 'Role permissions', id: 'PERMISSIONS' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id)}
            className={`min-h-[40px] px-4 py-2 rounded-full text-[14px] font-medium cursor-pointer transition-colors ${
              subTab === tab.id
                ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
                : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: STAFF TABLE */}
      {subTab === 'STAFF' && (
        <div className="rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-[var(--line)] text-[13px] font-medium text-[var(--muted)] bg-[var(--surface)]/60 sticky top-0">
                  <th className="py-3.5 px-6 font-medium">Name</th>
                  <th className="py-3.5 px-3 font-medium">Role</th>
                  <th className="py-3.5 px-3 font-medium">Station</th>
                  <th className="py-3.5 px-3 font-medium">Duty</th>
                  <th className="py-3.5 px-3 text-right font-medium">
                    Shifts this week
                  </th>
                  <th className="py-3.5 px-3 font-medium">Status</th>
                  <th className="py-3.5 px-6 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {state.staff.map((member) => {
                  const isInactive = member.isActive === false;
                  return (
                    <tr
                      key={member.id}
                      className={`min-h-[60px] hover:bg-[var(--surface)]/65 transition-colors ${
                        isInactive ? 'opacity-55' : ''
                      }`}
                    >
                      <td className="py-3 px-6">
                        <span className="font-display font-semibold text-[15px] text-[var(--ink)] block">
                          {member.name}
                        </span>
                        {member.pinResetAt && (
                          <span className="text-[13px] text-[var(--brand)]">
                            PIN reset in session
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-medium text-[var(--ink)]">
                        {member.role}
                      </td>
                      <td className="py-3 px-3 text-[var(--ink-2)]">
                        {member.primaryStation}
                      </td>
                      <td className="py-3 px-3">
                        <Marker
                          kind={member.isOnDuty ? 'available' : 'new'}
                          label={member.isOnDuty ? 'On duty' : 'Off duty'}
                        />
                      </td>
                      <td className="py-3 px-3 text-right text-[var(--ink)] tabular-nums">
                        {member.shiftsWorkedThisWeek ?? 4}
                      </td>
                      <td className="py-3 px-3">
                        <Marker
                          kind={isInactive ? 'unavailable' : 'done'}
                          label={isInactive ? 'Inactive' : 'Active'}
                        />
                      </td>
                      <td className="py-3 px-6 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          aria-label={`Actions for ${member.name}`}
                          onClick={() => setRowActionStaff(member)}
                        >
                          Actions
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: WEEKLY ROSTER */}
      {subTab === 'ROSTER' && (
        <div
          className="space-y-5"
          data-explain="roster-feeds-wait-estimate"
        >
          <div className="p-6 rounded-[28px] bg-[var(--raised)] alba-e1 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <Marker
                  kind="available"
                  label={`Active slot: ${currentSlot.weekday} · ${currentSlot.slot}`}
                />
                <span className="text-[14px] text-[var(--muted)]">
                  Rostered baristas:{' '}
                  <strong className="text-[var(--ink)]">
                    {currentSlot.rosteredBaristasCount}
                  </strong>
                </span>
              </div>
              <p className="text-[14px] text-[var(--ink-2)]">
                Changes to the active slot ({currentSlot.weekday} ·{' '}
                {currentSlot.slot}) update live wait times across counter,
                barista display, and guest menu.
              </p>
            </div>
            <div className="text-right">
              <span className="text-[13px] text-[var(--muted)] block">
                Current live wait
              </span>
              <span className="font-display font-semibold text-2xl text-[var(--ink)]">
                {waitEst.formattedRange}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {DAYS.map((day) => (
              <button
                key={day}
                type="button"
                onClick={() => setSelectedDay(day)}
                className={`min-h-[40px] px-4 py-2 rounded-full text-[13px] font-medium cursor-pointer transition-colors ${
                  selectedDay === day
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)] alba-e1'
                    : 'bg-[var(--raised)] text-[var(--ink-2)] hover:text-[var(--ink)] alba-e1'
                }`}
              >
                {day}
                {day === currentSlot.weekday ? ' (Today)' : ''}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {SLOTS.map((slot) => {
              const assignedIds =
                state.weeklyRoster[selectedDay]?.[slot.id] || [];
              const isLiveSlot =
                selectedDay === currentSlot.weekday &&
                slot.id === currentSlot.slot;
              const rosteredBaristas = assignedIds
                .map((id) => state.staff.find((s) => s.id === id))
                .filter((s) => s && s.role === 'BARISTA').length;

              return (
                <div
                  key={slot.id}
                  className={`p-5 rounded-[28px] bg-[var(--raised)] space-y-4 ${
                    isLiveSlot
                      ? 'ring-2 ring-[var(--brand)] alba-e2'
                      : 'alba-e1'
                  }`}
                >
                  <div className="flex items-center justify-between border-b border-[var(--line)] pb-3">
                    <div>
                      <h3 className="font-display font-semibold text-[16px] text-[var(--ink)]">
                        {slot.label}{' '}
                        <span className="text-[13px] font-normal text-[var(--muted)]">
                          ({slot.hours})
                        </span>
                      </h3>
                      <span className="text-[13px] text-[var(--muted)]">
                        {rosteredBaristas} barista(s) · {assignedIds.length}{' '}
                        staff
                      </span>
                    </div>
                    {isLiveSlot && (
                      <Marker kind="available" label="Active slot" />
                    )}
                  </div>

                  <div className="divide-y divide-[var(--line)] text-[14px]">
                    {state.staff
                      .filter((s) => s.isActive !== false)
                      .map((member) => {
                        const isAssigned = assignedIds.includes(member.id);
                        return (
                          <label
                            key={member.id}
                            className="py-2.5 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <div>
                              <span className="font-medium text-[var(--ink)]">
                                {member.name}
                              </span>{' '}
                              <span className="text-[13px] text-[var(--muted)]">
                                ({member.role} · {member.primaryStation})
                              </span>
                            </div>
                            <input
                              type="checkbox"
                              checked={isAssigned}
                              onChange={() =>
                                handleToggleRosterAssignment(
                                  selectedDay,
                                  slot.id,
                                  member.id
                                )
                              }
                              className="h-4 w-4 accent-[var(--brand)] cursor-pointer"
                            />
                          </label>
                        );
                      })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* TAB 3: ROLE & PERMISSIONS MATRIX */}
      {subTab === 'PERMISSIONS' && (
        <div
          className="rounded-[28px] bg-[var(--raised)] alba-e1 overflow-hidden"
          data-explain="permissions-matrix"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-[var(--line)] text-[13px] font-medium text-[var(--muted)] bg-[var(--surface)]/60 sticky top-0">
                  <th className="py-3.5 px-6 font-medium">Action</th>
                  <th className="py-3.5 px-3 text-center font-medium">
                    Guest
                  </th>
                  <th className="py-3.5 px-3 text-center font-medium">
                    Cashier
                  </th>
                  <th className="py-3.5 px-3 text-center font-medium">
                    Barista
                  </th>
                  <th className="py-3.5 px-6 text-center font-medium">
                    Manager
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]">
                {permissionsMatrix.map((row) => (
                  <tr
                    key={row.capability}
                    className="min-h-[60px] hover:bg-[var(--surface)]/65 transition-colors"
                  >
                    <td className="py-3 px-6 font-medium text-[var(--ink)]">
                      {row.capability}
                    </td>
                    {(['GUEST', 'CASHIER', 'BARISTA', 'MANAGER'] as const).map(
                      (r) => (
                        <td key={r} className="py-3 px-3 text-center">
                          {row[r] ? (
                            <span className="text-[var(--brand)] font-semibold">
                              Allowed
                            </span>
                          ) : (
                            <span className="text-[var(--muted)]">—</span>
                          )}
                        </td>
                      )
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Row Actions Sheet */}
      <Sheet
        open={Boolean(rowActionStaff)}
        onClose={() => setRowActionStaff(null)}
        title={rowActionStaff ? rowActionStaff.name : 'Staff actions'}
        subtitle={
          rowActionStaff
            ? `${rowActionStaff.role} · ${rowActionStaff.primaryStation}`
            : undefined
        }
        width="md"
      >
        {rowActionStaff && (
          <div className="space-y-3">
            <Button
              variant="primary"
              size="md"
              className="w-full justify-start"
              onClick={() => {
                const m = rowActionStaff;
                setRowActionStaff(null);
                openEditStaff(m);
              }}
            >
              Edit role & duty status
            </Button>

            <Button
              variant="secondary"
              size="md"
              className="w-full justify-start"
              onClick={async () => {
                const m = rowActionStaff;
                setRowActionStaff(null);
                await handleResetPin(m);
              }}
            >
              Reset sign-in PIN
            </Button>

            <div className="pt-4 border-t border-[var(--line)] space-y-2">
              <span className="text-[13px] font-medium text-[var(--muted)] block">
                Advanced
              </span>
              {rowActionStaff.isActive === false ? (
                <Button
                  variant="secondary"
                  size="md"
                  className="w-full justify-start"
                  onClick={async () => {
                    const m = rowActionStaff;
                    setRowActionStaff(null);
                    await handleReactivate(m);
                  }}
                >
                  Reactivate staff member
                </Button>
              ) : (
                <Button
                  variant="danger"
                  size="md"
                  className="w-full justify-start"
                  disabled={
                    rowActionStaff.role === 'MANAGER' &&
                    activeManagersCount <= 1
                  }
                  onClick={() => {
                    const m = rowActionStaff;
                    setRowActionStaff(null);
                    setDeactivateConfirmStaff(m);
                  }}
                >
                  {rowActionStaff.role === 'MANAGER' && activeManagersCount <= 1
                    ? 'Cannot deactivate last manager'
                    : 'Deactivate staff member'}
                </Button>
              )}
            </div>
          </div>
        )}
      </Sheet>

      {/* Add / Edit Staff Sheet */}
      <Sheet
        open={isCreatingStaff || Boolean(editingStaff)}
        onClose={() => {
          setIsCreatingStaff(false);
          setEditingStaff(null);
        }}
        title={
          editingStaff ? `Edit staff · ${editingStaff.name}` : 'Add staff member'
        }
        subtitle="Configure role, station, and active duty status."
        width="md"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setIsCreatingStaff(false);
                setEditingStaff(null);
              }}
            >
              Cancel
            </Button>
            <Button variant="primary" size="sm" onClick={handleSaveStaff}>
              Save staff member
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Full name
            </span>
            <input
              type="text"
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="e.g. Clara Vance"
              className="w-full min-h-[44px] px-3.5 py-2 text-[14px] rounded-[14px] bg-[var(--surface)] border border-[var(--line)] text-[var(--ink)]"
            />
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Role
            </span>
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as StaffRole)}
              className="w-full min-h-[44px] px-3 py-2 text-[14px] bg-[var(--surface)] border border-[var(--line)] rounded-[14px] text-[var(--ink)]"
            >
              <option value="BARISTA">Barista</option>
              <option value="CASHIER">Cashier</option>
              <option value="MANAGER">Manager</option>
            </select>
          </label>

          <label className="block space-y-1.5">
            <span className="text-[13px] font-medium text-[var(--ink-2)]">
              Primary station
            </span>
            <select
              value={staffStation}
              onChange={(e) =>
                setStaffStation(e.target.value as Staff['primaryStation'])
              }
              className="w-full min-h-[44px] px-3 py-2 text-[14px] bg-[var(--surface)] border border-[var(--line)] rounded-[14px] text-[var(--ink)]"
            >
              <option value="BAR">Bar</option>
              <option value="KITCHEN">Kitchen</option>
              <option value="COUNTER">Counter</option>
              <option value="ALL">All stations</option>
            </select>
          </label>

          <label className="flex items-center gap-2.5 text-[14px] text-[var(--ink)] cursor-pointer pt-2">
            <input
              type="checkbox"
              checked={staffOnDuty}
              onChange={(e) => setStaffOnDuty(e.target.checked)}
              className="h-4 w-4 accent-[var(--brand)]"
            />
            Currently on duty
          </label>

          {editingStaff && editingStaff.isActive !== false && (
            <div className="pt-3 border-t border-[var(--line)] space-y-3">
              <button
                type="button"
                aria-expanded={showAdvancedInEditor}
                onClick={() => setShowAdvancedInEditor((v) => !v)}
                className="text-[14px] font-medium text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                {showAdvancedInEditor ? 'Hide advanced ▴' : 'Advanced ▾'}
              </button>

              {showAdvancedInEditor && (
                <div className="p-4 rounded-[18px] bg-[var(--surface)] space-y-2.5">
                  <p className="text-[13px] text-[var(--ink-2)]">
                    Deactivating removes this team member from active shifts and
                    the weekly roster while keeping past shift history.
                  </p>
                  <Button
                    variant="danger"
                    size="sm"
                    disabled={
                      editingStaff.role === 'MANAGER' &&
                      activeManagersCount <= 1
                    }
                    onClick={() => setDeactivateConfirmStaff(editingStaff)}
                  >
                    Deactivate staff member
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>
      </Sheet>

      {/* Deactivate Confirmation Dialog */}
      <Dialog
        open={Boolean(deactivateConfirmStaff)}
        onClose={() => setDeactivateConfirmStaff(null)}
        title={
          deactivateConfirmStaff
            ? `Deactivate ${deactivateConfirmStaff.name}?`
            : 'Deactivate staff member?'
        }
        description="They will no longer appear on duty or in the active weekly roster. You can reactivate them anytime from the staff list."
        confirmLabel="Deactivate"
        cancelLabel="Cancel"
        variant="danger"
        onConfirm={() => {
          if (deactivateConfirmStaff) {
            handleConfirmDeactivate(deactivateConfirmStaff);
          }
        }}
      />
    </div>
  );
};
