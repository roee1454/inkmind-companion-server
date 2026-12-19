# Restore sign-in by emailed code

Sign-in by a 6-digit code mailed to the member was switched off on 2026-12-19 (BC-081): Google sign-in and passkeys are the ways in. The routes are gone from the API and the app; **the code behind them is kept**. This page says what is left, and how to bring it back.

## What stays in the repository

| Piece | Where | State |
|---|---|---|
| Issuing and checking codes (HMAC, 5 attempts, 60 s between sends, 5 an hour) | `src/domain/auth/login-code/login-code.service.ts`, `login-code.rules.ts` | kept, still a provider of `AuthModule`, tested by `login-code.rules.spec.ts` |
| Request bodies (`CodeRequestDto`, `CodeVerifyDto`, `BootstrapDto`) | `src/domain/auth/login-code/login-code.dto.ts` | kept, imported by nothing |
| The mail | `MailService.sendLoginCode`, `src/platform/mail/templates/login-code.mail.ts` | kept |
| Error codes (`code_invalid`, `code_rate_limited`, ...) | `src/platform/common/errors/error-catalogue.ts` | kept |
| Table `login_codes` | `prisma/schema/identity.prisma` | kept, empty from now on |

Removed: the four routes (`POST /auth/code`, `/auth/code/verify`, `/auth/bootstrap/code`, `/auth/bootstrap`), the `AuthService` methods behind them, the e2e file `test/auth-code.e2e-spec.ts` and the e2e helpers that read a code from the mail (`mailedCode`, `signInWithCode`; `bootstrapOwner` now writes the owner to the database), and the dev-flow harness's code sign-in (`scripts/dev-flow/lib/http.mjs` `signIn` and `mailedCode`, the `studio-setup` bootstrap steps): `signIn` now writes a session into the flow database. `canSignIn` moved to `src/domain/auth/can-sign-in.rules.ts` because passkeys and Google use it too. The page that connects an AI app signs in with Google now, not with a code.

The last commit that has everything, with its tests, is the parent of the commit that removed it: `git log --diff-filter=D -- test/auth-code.e2e-spec.ts` finds it, and `git show <that commit>^:test/auth-code.e2e-spec.ts` prints the e2e test.

## Server steps

1. In `AuthService` inject `LoginCodeService` and `MailService` again, import `canSignIn` and `LOGIN_CODE_TTL_MS`, and add the methods below.
2. In `AuthController` add the routes below, and import the DTOs from `./login-code/login-code.dto.js` (the controller used to import them from `auth.dto.js`).
3. Add `already_bootstrapped: { status: 409, message: 'כבר קיים חשבון מנהל.' }` back to `error-catalogue.ts` (the structure check refuses a code nothing uses, so it was removed).
4. `pnpm openapi:export` and commit `openapi.json`; the generated Kotlin and Dart clients regain `authControllerRequestCode`, `authControllerVerifyCode`, `authControllerRequestBootstrapCode` and `authControllerBootstrap`.
5. Bring back `test/auth-code.e2e-spec.ts` from git, and the `mailedCode` and `signInWithCode` helpers if a test needs them.

### Controller routes (as they were)

```ts
  @ApiProblems(400, 409, 429)
  @Public()
  @Throttle(STRICT)
  @Post('bootstrap/code')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Mail a code to the address that will own the studio',
    description: 'Only while no staff account exists.',
  })
  @ZodResponse({
    status: 202,
    type: CodeRequestedDto,
    description: 'Code mailed',
  })
  requestBootstrapCode(@Body() dto: CodeRequestDto): Promise<CodeRequestedDto> {
    return this.auth.requestBootstrapCode(dto.email);
  }

  @ApiProblems(400, 401, 409, 429)
  @Public()
  @Throttle(STRICT)
  @Post('bootstrap')
  @ZodResponse({
    status: 201,
    type: SessionDto,
    description: 'First owner created and signed in',
  })
  async bootstrap(
    @Body() dto: BootstrapDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Headers('x-client') client: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    return this.deliver(
      await this.auth.bootstrap(dto, userAgent),
      this.isWeb(client),
      res,
    );
  }

  @ApiProblems(400, 429)
  @Public()
  @Throttle(STRICT)
  @Post('code')
  @HttpCode(202)
  @ApiOperation({
    summary: 'Mail a sign-in code',
    description:
      'Answers the same for every address, account or not. The code is mailed only to a member who can sign in.',
  })
  @ZodResponse({
    status: 202,
    type: CodeRequestedDto,
    description: 'Request accepted',
  })
  requestCode(@Body() dto: CodeRequestDto): Promise<CodeRequestedDto> {
    return this.auth.requestCode(dto.email);
  }

  @ApiProblems(400, 401, 429)
  @Public()
  @Throttle(STRICT)
  @Post('code/verify')
  @HttpCode(200)
  @ZodResponse({
    status: 200,
    type: SessionDto,
    description: 'Access and refresh tokens',
  })
  async verifyCode(
    @Body() dto: CodeVerifyDto,
    @Headers('user-agent') userAgent: string | undefined,
    @Headers('x-client') client: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    return this.deliver(
      await this.auth.verifyCode(dto.email, dto.code, userAgent),
      this.isWeb(client),
      res,
    );
  }
```

### Service methods (as they were)

`BOOTSTRAP_LOCK_ID = 7_305_001` is also used by `GoogleSignInService`; keep the two equal so a code and a Google sign-in cannot both create the first owner.

```ts
  /** Mails a code to the address that will own the studio. Only possible while no staff exists. */
  async requestBootstrapCode(email: string): Promise<CodeRequestedDto> {
    if (!(await this.needsBootstrap()))
      throw domainError('already_bootstrapped');
    const { code, resendAfterSeconds } = await this.codes.issue(
      email,
      'bootstrap',
    );
    await this.mail.sendLoginCode(email, {
      name: '',
      code,
      validMinutes: LOGIN_CODE_TTL_MS / 60_000,
    });
    return { resendAfterSeconds };
  }

  /** Creates the first account (an owner) once the code proves the address, and signs it in. */
  async bootstrap(dto: BootstrapDto, userAgent?: string): Promise<SessionDto> {
    if (!(await this.needsBootstrap()))
      throw domainError('already_bootstrapped');
    await this.codes.verify(dto.email, 'bootstrap', dto.code);
    const staff = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${BOOTSTRAP_LOCK_ID}::bigint)`;
      if ((await tx.staff.count()) > 0)
        throw domainError('already_bootstrapped');
      return this.staff.createOwner(tx, {
        name: dto.name,
        email: dto.email,
        phone: dto.phone,
      });
    });
    return this.session(staff, userAgent);
  }

  /** Answers the same for every address; the code is mailed only to a member who can sign in. */
  async requestCode(email: string): Promise<CodeRequestedDto> {
    const staff = await this.prisma.staff.findUnique({ where: { email } });
    const { code, resendAfterSeconds } = await this.codes.issue(email, 'login');
    if (staff && canSignIn(staff)) {
      await this.mail.sendLoginCode(staff.email, {
        name: staff.name,
        code,
        validMinutes: LOGIN_CODE_TTL_MS / 60_000,
      });
    }
    return { resendAfterSeconds };
  }

  async verifyCode(
    email: string,
    code: string,
    userAgent?: string,
  ): Promise<SessionDto> {
    await this.codes.verify(email, 'login', code);
    const staff = await this.prisma.staff.findUnique({ where: { email } });
    // A code is only ever mailed to a member who can sign in; this catches one deactivated since.
    if (!staff || !canSignIn(staff)) throw domainError('account_inactive');
    return this.session(staff, userAgent);
  }
```

## App steps (repository `inkmind-companion`)

The app side was removed in the matching pull request (repository `inkmind-companion`, branch `claude/project-thread-mxqmr8`). To bring it back, take the removed files and lines from that pull request's diff:

- `lib/features/auth/screens/login_screen.dart`: the "כניסה עם קוד במייל" link and the email and code forms.
- `lib/features/auth/screens/setup_screen.dart` and `state/setup_form.dart`: the details-and-code form of the first owner.
- `lib/features/auth/state/login_form.dart`: `requestCode` and `verify`.
- `lib/features/auth/widgets/resend_code_button.dart` (deleted). `AppCodeField` (design system) and `FieldRules.code` are still in the app, unused.
- `lib/core/auth/auth_repository.dart` (`requestCode`, `verifyCode`), `lib/features/auth/data/account_repository.dart` (`requestBootstrapCode`, `bootstrap`), `SessionController.signInWithCode`.
- `assets/mock/auth/routes.json` (the four routes), `code_requested.json`, `errors/already_bootstrapped.json` and the `auth.verifyCode` / `auth.bootstrap` handlers of the mock server.
- `packages/inkmind_api`: regenerate from `openapi.json` after step 3.

## Before turning it back on

- The mail server must work (production refuses to boot without SMTP settings).
- The limits above are what protects a 6-digit code; do not loosen them.
- Decide how an App Store reviewer signs in (see [ADR 0003](../adr/0003-sign-in-by-emailed-code.md)).
