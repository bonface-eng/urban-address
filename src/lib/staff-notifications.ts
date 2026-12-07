import { escapeEmailHtml, sendTransactionalEmail } from '@/lib/resend';
import { customerNotificationEmail } from '@/lib/email/templates';
import { PRIMARY_SUPER_ADMIN_EMAIL } from '@/lib/primary-admin';

type StaffRequestNotice = {
  fullName: string;
  phoneNumber: string;
  email: string;
  requestedRole: string;
  requestedUnits: string[];
  userId: string;
  submittedAt: string;
};

export async function notifyPrimaryStaffRequest(request: StaffRequestNotice): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) return false;
  const e = escapeEmailHtml;
  const html = `<h1>New staff access request</h1><p><strong>Name:</strong> ${e(request.fullName)}</p><p><strong>Phone:</strong> ${e(request.phoneNumber)}</p><p><strong>Email:</strong> ${e(request.email)}</p><p><strong>Requested role:</strong> ${e(request.requestedRole)}</p><p><strong>Business units:</strong> ${e(request.requestedUnits.join(', '))}</p><p><strong>Submitted:</strong> ${e(request.submittedAt)}</p><p><strong>Account ID:</strong> ${e(request.userId)}</p><p><strong>Status:</strong> PENDING</p><p>Review this request in Staff Management. No password or authentication data is included.</p>`;
  await sendTransactionalEmail({
    sender: 'general',
    to: PRIMARY_SUPER_ADMIN_EMAIL,
    subject: `Staff access request: ${request.fullName}`,
    html,
    text: `New staff access request\nName: ${request.fullName}\nPhone: ${request.phoneNumber}\nEmail: ${request.email}\nRequested role: ${request.requestedRole}\nBusiness units: ${request.requestedUnits.join(', ')}\nSubmitted: ${request.submittedAt}\nAccount ID: ${request.userId}\nStatus: PENDING\nReview in Staff Management. No password or authentication data is included.`,
  });
  return true;
}

export async function notifyStaffAccessDecision(input: {
  name: string;
  email: string;
  approved: boolean;
  finalRole?: string;
  reason?: string;
}): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) return false;
  const message = input.approved
    ? `Your staff access request has been approved. Your assigned role is ${input.finalRole || 'staff'}. Sign in to access the modules assigned to your account.`
    : `Your staff access request has been rejected.${input.reason ? ` Reason: ${input.reason}` : ''} Contact Urban Auto Express if you need more information.`;
  const email = customerNotificationEmail({
    name: input.name,
    email: input.email,
    subject: input.approved ? 'Your Urban Auto Express staff access was approved' : 'Update on your Urban Auto Express staff request',
    heading: input.approved ? 'Staff access approved' : 'Staff request update',
    message,
  });
  await sendTransactionalEmail({ sender: 'auth', to: input.email, ...email });
  return true;
}
