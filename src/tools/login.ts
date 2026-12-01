import { acceptedContent, inputRequired, inputResponse } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { type LoginOutcome, login, pendingPrompt } from '../bot/login.js';
import { clientSupportsElicitation, guard, ok, type ToolDeps, WRITE_IDEMPOTENT } from './common.js';

const DoneSchema = z.object({
  done: z.boolean().describe('I finished the sign-in in the browser window.'),
});

const DIALOG =
  'Kleinanzeigen wants you to confirm the sign-in. In the browser window that just opened: enter the code from the ' +
  'SMS or e-mail, or solve the CAPTCHA, until you are signed in. Then confirm here. (The window stays open until you confirm.)';

const MESSAGES: Record<LoginOutcome['status'], string> = {
  signed_in:
    'Signed in. The session is saved in the workspace; publishing and the other account tools work in the background again.',
  waiting_for_user:
    "A browser window is open on the user's computer and Kleinanzeigen asks for a code or a CAPTCHA. Ask the user to finish " +
    'the sign-in there and to tell you when they are done; then call kleinanzeigen_login with done: true. Never ask for the ' +
    'code or the password in chat. To stop, call it with cancel: true.',
  running:
    "kleinanzeigen-bot is still signing in (a browser window is open on the user's computer). Call kleinanzeigen_login " +
    'again to keep waiting; if the user says the browser asks them for something, they finish it there and you call with done: true.',
  cancelled: 'The sign-in was stopped and the browser window closed.',
};

export function registerLoginTool({ server, config }: ToolDeps) {
  server.registerTool(
    'kleinanzeigen_login',
    {
      title: 'Sign in to Kleinanzeigen',
      description:
        "Signs in to the user's Kleinanzeigen account in a visible browser window on the user's computer, with the configured " +
        'credentials, so the user can enter an SMS or e-mail code or solve a CAPTCHA there. Use it when a tool reports a CAPTCHA, ' +
        'a verification code or paused account requests, or kleinanzeigen_check_setup reports no browser session. ' +
        'One sign-in can take several calls: status waiting_for_user means the user finishes the step in the browser window and ' +
        'you call again with done: true (clients with dialogs ask the user directly); status running means call again to keep waiting. ' +
        'Runs no other bot command meanwhile. Never ask for the password or a code in chat.',
      inputSchema: z.object({
        done: z
          .boolean()
          .optional()
          .describe(
            'The user said they finished the sign-in in the browser window. Only after the user said so.',
          ),
        cancel: z.boolean().optional().describe('Stop the running sign-in and close its browser window.'),
      }),
      outputSchema: z.object({
        status: z.enum(['signed_in', 'waiting_for_user', 'running', 'cancelled']),
        message: z.string(),
        log_tail: z.array(z.string()).describe('The last lines of the bot (credentials removed).'),
      }),
      annotations: WRITE_IDEMPOTENT,
    },
    guard('kleinanzeigen_login', async ({ done, cancel }, ctx) => {
      const dialogs = config.confirmation === 'elicitation' && clientSupportsElicitation(server, ctx);
      let confirmed = done === true;
      const asked = pendingPrompt(config);
      if (dialogs && asked !== undefined && !cancel) {
        const key = `signed_in_${asked}`;
        const answer = inputResponse(ctx.mcpReq.inputResponses, key);
        if (answer.kind === 'elicit' && answer.action !== 'accept') {
          // A declined dialog leaves the browser open: the user may still be in the middle of it, or
          // their client declines dialogs on its own. The model takes over from here.
          return ok({
            status: 'waiting_for_user' as const,
            message: `The dialog was declined. ${MESSAGES.waiting_for_user}`,
            log_tail: [],
          });
        }
        if (acceptedContent(ctx.mcpReq.inputResponses, key, DoneSchema)?.done) confirmed = true;
      }
      const outcome = await login(config, {
        done: confirmed,
        cancel: cancel === true,
        signal: ctx.mcpReq.signal,
      });
      if (outcome.status === 'waiting_for_user' && dialogs) {
        return inputRequired({
          inputRequests: {
            [`signed_in_${outcome.prompt}`]: inputRequired.elicit({
              message: DIALOG,
              requestedSchema: DoneSchema,
            }),
          },
        });
      }
      return ok({ status: outcome.status, message: MESSAGES[outcome.status], log_tail: outcome.log_tail });
    }),
  );
}
