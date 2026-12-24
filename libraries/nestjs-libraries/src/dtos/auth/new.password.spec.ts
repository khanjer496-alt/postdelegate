import { validateSync } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  CreateOrgUserDto,
  PASSWORD_COMMON,
  PASSWORD_LENGTH,
} from './create.org.user.dto';
import { ForgotReturnPasswordDto } from './forgot-return.password.dto';
import { LoginUserDto } from './login.user.dto';

const local = {
  provider: 'LOCAL',
  email: 'owner@example.test',
  company: 'Wild Oak',
};

describe('new passwords', () => {
  it.each([
    ['A whole phrase', PASSWORD_LENGTH],
    ['A whole phrase!', undefined],
    ['A whole phrase!' + 'x'.repeat(49), undefined],
    ['A whole phrase!' + 'x'.repeat(50), PASSWORD_LENGTH],
    ['password123456789', PASSWORD_COMMON],
    ['abc', PASSWORD_LENGTH],
  ])('uses the same rule on both forms for %s', (password, message) => {
    const signup = plainToInstance(CreateOrgUserDto, { ...local, password });
    const reset = plainToInstance(ForgotReturnPasswordDto, {
      password,
      repeatPassword: password,
      token: 'example',
    });
    for (const dto of [signup, reset]) {
      expect(validateSync(dto)[0]?.constraints?.newPassword).toBe(message);
      if (!message) expect(validateSync(dto)).toEqual([]);
    }
  });

  it('keeps existing passwords valid on login and provider signup passwordless', () => {
    expect(
      validateSync(plainToInstance(LoginUserDto, { ...local, password: 'old' }))
    ).toEqual([]);
    expect(
      validateSync(
        plainToInstance(CreateOrgUserDto, {
          provider: 'GOOGLE',
          providerToken: 'example',
          company: 'Wild Oak',
        })
      )
    ).toEqual([]);
    expect(
      validateSync(
        plainToInstance(CreateOrgUserDto, {
          ...local,
          password: 'old',
          providerToken: 'not-used',
        })
      )[0]?.constraints?.newPassword
    ).toBe(PASSWORD_LENGTH);
  });
});
