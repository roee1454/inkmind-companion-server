import type { ProjectStage } from '../../../generated/prisma/enums.js';

/** A project stage as staff and the bot say it. */
export const PROJECT_STAGE_LABELS: Record<ProjectStage, string> = {
  inquiry: 'פנייה',
  consultation_scheduled: 'נקבעה פגישת ייעוץ',
  consultation_done: 'בוצעה פגישת ייעוץ',
  quoted: 'נשלחה הצעת מחיר',
  booked: 'נקבע סשן',
  in_progress: 'בעבודה',
  completed: 'הושלם',
  lost: 'אבוד',
};
