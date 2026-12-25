import ConfigValidator from '../../adminforth/modules/configValidator';

const auth = { usersResourceId: 'users', usernameField: 'email', passwordHashField: 'password_hash' };
const resources = [{ resourceId: 'users', table: 'users', dataSource: 'db', columns: [] }];

const validate = (config: object) => () =>
  new ConfigValidator({ codeInjector: { allComponentNames: {} } } as any, { resources, menu: [], dataSources: [], ...config } as any).validateConfig();

it.each([
  ['customization.styles', { customization: { styles: { colors: {} } } }],
  ['auth.loginBackgroundImage', { auth: { ...auth, loginBackgroundImage: 'https://example.com/a.jpg' } }],
  ['auth.loginBackgroundPosition', { auth: { ...auth, loginBackgroundPosition: 'over' } }],
  ['auth.removeBackgroundBlendMode', { auth: { ...auth, removeBackgroundBlendMode: true } }],
])('%s stops the start and names the upgrade guide', (option, config) => {
  expect(validate(config)).toThrow(new RegExp(`${option}.*/docs/tutorial/Advanced/upgrading-to-v5/`));
});
