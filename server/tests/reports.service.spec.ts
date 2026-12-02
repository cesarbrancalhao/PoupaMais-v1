import { Test, TestingModule } from '@nestjs/testing';
import { ReportsService } from '../src/reports/reports.service';
import { DatabaseService } from '../src/database/database.service';
import { ImportDto } from '../src/reports/dto/import.dto';

describe('ReportsService', () => {
  let reportsService: ReportsService;
  let databaseService: jest.Mocked<DatabaseService>;

  const makeRouter = (overrides: Record<string, (params: any[]) => any> = {}) => {
    return jest.fn((text: string, params?: any[]) => {
      if (overrides[text]) return overrides[text](params || []);
      return { rows: [] };
    });
  };

  beforeEach(async () => {
    const mockDatabaseService = {
      query: jest.fn(),
      getClient: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportsService,
        { provide: DatabaseService, useValue: mockDatabaseService },
      ],
    }).compile();

    reportsService = module.get<ReportsService>(ReportsService);
    databaseService = module.get(DatabaseService) as jest.Mocked<DatabaseService>;
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  describe('importData', () => {
    it('imports a new category and links it to a following expense', async () => {
      databaseService.query = makeRouter({
        'SELECT id FROM expense_category WHERE user_id = $1 AND name = $2': () => ({
          rows: [],
        }),
        'INSERT INTO expense_category (name, icon, user_id) VALUES ($1, $2, $3) RETURNING id': () => ({
          rows: [{ id: 42 }],
        }),
        'INSERT INTO expense (name, value, recurring, date, due_date, expense_category_id, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id': (
          params,
        ) => {
          expect(params[5]).toBe(42);
          return { rows: [{ id: 7 }] };
        },
      });

      const dto: ImportDto = {
        rows: [
          { type: 'expense_category', name: 'New Cat', icon: 'Home' },
          { type: 'expense', name: 'Bread', value: 5.5, date: '2026-07-06', category_name: 'New Cat' },
        ],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Category "New Cat" imported');
      expect(result.results).toContain('Expense "Bread" imported');
    });

    it('skips an existing category instead of duplicating it', async () => {
      databaseService.query = makeRouter({
        'SELECT id FROM expense_category WHERE user_id = $1 AND name = $2': () => ({
          rows: [{ id: 9 }],
        }),
      });

      const dto: ImportDto = {
        rows: [{ type: 'expense_category', name: 'Food', icon: 'Utensils' }],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Category "Food" already exists, skipped');
      expect(databaseService.query).not.toHaveBeenCalledWith(
        expect.stringContaining('INSERT INTO expense_category'),
        expect.anything(),
      );
    });

    it('imports an expense without category when the category is unknown', async () => {
      const insertSpy = jest.fn(() => ({ rows: [{ id: 3 }] }));
      databaseService.query = makeRouter({
        'INSERT INTO expense (name, value, recurring, date, due_date, expense_category_id, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id':
          insertSpy,
      });

      const dto: ImportDto = {
        rows: [{ type: 'expense', name: 'Mystery', value: 10, date: '2026-07-06', category_name: 'Nope' }],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Expense "Mystery" imported');
      expect(insertSpy).toHaveBeenCalledWith(expect.arrayContaining([null]));
    });

    it('imports incomes linked to a source declared in the same file', async () => {
      databaseService.query = makeRouter({
        'SELECT id FROM income_source WHERE user_id = $1 AND name = $2': () => ({ rows: [] }),
        'INSERT INTO income_source (name, icon, user_id) VALUES ($1, $2, $3) RETURNING id': () => ({
          rows: [{ id: 5 }],
        }),
        'INSERT INTO income (name, value, recurring, date, due_date, income_source_id, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id': (
          params,
        ) => {
          expect(params[5]).toBe(5);
          return { rows: [{ id: 8 }] };
        },
      });

      const dto: ImportDto = {
        rows: [
          { type: 'income_source', name: 'Salary', icon: 'Briefcase' },
          { type: 'income', name: 'Zazmic', value: 18000, date: '2026-07-06', source_name: 'Salary' },
        ],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Source "Salary" imported');
      expect(result.results).toContain('Income "Zazmic" imported');
    });

    it('imports a goal and links a goal_contribution to it', async () => {
      databaseService.query = makeRouter({
        'SELECT id FROM goal WHERE user_id = $1 AND name = $2': () => ({ rows: [] }),
        'INSERT INTO goal (name, description, value, current_value, monthly_savings, start_date, target_date, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id': () => ({
          rows: [{ id: 11 }],
        }),
        'INSERT INTO goal_contribution (goal_id, value, date, observation, user_id) VALUES ($1, $2, $3, $4, $5)': (
          params,
        ) => {
          expect(params[0]).toBe(11);
          return { rows: [] };
        },
      });

      const dto: ImportDto = {
        rows: [
          { type: 'goal', name: 'Reserva 2 Anos', value: 112000, current_value: 0, monthly_savings: 6000 },
          { type: 'goal_contribution', value: 1000, date: '2026-07-06', goal_name: 'Reserva 2 Anos' },
        ],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Goal "Reserva 2 Anos" imported');
      expect(result.results).toContain('Goal contribution for "Reserva 2 Anos" imported');
    });

    it('skips a goal_contribution whose goal is not found', async () => {
      databaseService.query = makeRouter({});

      const dto: ImportDto = {
        rows: [{ type: 'goal_contribution', value: 1000, date: '2026-07-06', goal_name: 'Missing' }],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Goal "Missing" not found for contribution, skipped');
    });

    it('resolves an expense_exclusion by name when it was not imported in the same file', async () => {
      databaseService.query = makeRouter({
        'SELECT id FROM expense WHERE user_id = $1 AND name = $2 LIMIT 1': () => ({
          rows: [{ id: 21 }],
        }),
        'INSERT INTO expense_exclusion (expense_id, exclusion_date, user_id) VALUES ($1, $2, $3)': (
          params,
        ) => {
          expect(params[0]).toBe(21);
          return { rows: [] };
        },
      });

      const dto: ImportDto = {
        rows: [
          { type: 'expense_exclusion', entity_name: 'Fatura', entity_type: 'expense', exclusion_date: '2026-08-01' },
        ],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Expense exclusion for "Fatura" imported');
    });

    it('imports wishlist rows with type and saga names', async () => {
      databaseService.query = makeRouter({
        'SELECT id FROM wishlist_type WHERE user_id = $1 AND name = $2': () => ({ rows: [] }),
        'INSERT INTO wishlist_type (name, icon, user_id) VALUES ($1, $2, $3) RETURNING id': () => ({
          rows: [{ id: 31 }],
        }),
        'SELECT id FROM wishlist_saga WHERE user_id = $1 AND name = $2': () => ({ rows: [] }),
        'INSERT INTO wishlist_saga (name, icon, user_id) VALUES ($1, $2, $3) RETURNING id': () => ({
          rows: [{ id: 32 }],
        }),
        'INSERT INTO wishlist (name, price, checked, priority, quarter, wishlist_type_id, saga_id, created_at, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)': (
          params,
        ) => {
          expect(params[5]).toBe(31);
          expect(params[6]).toBe(32);
          return { rows: [] };
        },
      });

      const dto: ImportDto = {
        rows: [
          { type: 'wishlist_type', name: 'Electronics', icon: 'Plug' },
          { type: 'wishlist_saga', name: 'Zazmic', icon: 'Plane' },
          {
            type: 'wishlist',
            name: 'Headphones',
            value: 400,
            priority: 'medium',
            quarter: '26Q4',
            type_name: 'Electronics',
            saga_name: 'Zazmic',
          },
        ],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Wishlist item "Headphones" imported');
    });

    it('links an expense to a category that already exists in the DB even when it is not in the file', async () => {
      databaseService.query = makeRouter({
        'SELECT id FROM expense_category WHERE user_id = $1 AND name = $2': (params) => {
          expect(params[0]).toBe(1);
          expect(params[1]).toBe('Food');
          return { rows: [{ id: 9 }] };
        },
        'INSERT INTO expense (name, value, recurring, date, due_date, expense_category_id, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id': (
          params,
        ) => {
          expect(params[5]).toBe(9);
          return { rows: [{ id: 7 }] };
        },
      });

      const dto: ImportDto = {
        rows: [{ type: 'expense', name: 'Bread', value: 5.5, date: '2026-07-06', category_name: 'Food' }],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Expense "Bread" imported');
    });

    it('links an income to a source that already exists in the DB even when it is not in the file', async () => {
      databaseService.query = makeRouter({
        'SELECT id FROM income_source WHERE user_id = $1 AND name = $2': () => ({ rows: [{ id: 5 }] }),
        'INSERT INTO income (name, value, recurring, date, due_date, income_source_id, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id': (
          params,
        ) => {
          expect(params[5]).toBe(5);
          return { rows: [{ id: 8 }] };
        },
      });

      const dto: ImportDto = {
        rows: [{ type: 'income', name: 'Zazmic', value: 18000, date: '2026-07-06', source_name: 'Salary' }],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Income "Zazmic" imported');
    });

    it('links a goal_contribution to a goal that already exists in the DB even when it is not in the file', async () => {
      databaseService.query = makeRouter({
        'SELECT id FROM goal WHERE user_id = $1 AND name = $2': () => ({ rows: [{ id: 3 }] }),
        'INSERT INTO goal_contribution (goal_id, value, date, observation, user_id) VALUES ($1, $2, $3, $4, $5)': (
          params,
        ) => {
          expect(params[0]).toBe(3);
          return { rows: [] };
        },
      });

      const dto: ImportDto = {
        rows: [{ type: 'goal_contribution', value: 1000, date: '2026-07-06', goal_name: 'Reserva 2 Anos' }],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results).toContain('Goal contribution for "Reserva 2 Anos" imported');
    });

    it('reports an error result instead of throwing when an insert fails', async () => {
      databaseService.query = makeRouter({
        'INSERT INTO expense (name, value, recurring, date, due_date, expense_category_id, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id': () => {
          throw new Error('boom');
        },
      });

      const dto: ImportDto = {
        rows: [{ type: 'expense', name: 'Boom', value: 1, date: '2026-07-06' }],
      };

      const result = await reportsService.importData(1, dto);

      expect(result.results.some((r) => r.startsWith('Error importing expense "Boom"'))).toBe(true);
    });

    it('scopes every lookup by the importing user id', async () => {
      const seenUserIds: number[] = [];
      databaseService.query = makeRouter({
        'SELECT id FROM expense_category WHERE user_id = $1 AND name = $2': (params) => {
          seenUserIds.push(params[0]);
          return { rows: [] };
        },
        'INSERT INTO expense_category (name, icon, user_id) VALUES ($1, $2, $3) RETURNING id': (
          params,
        ) => {
          seenUserIds.push(params[2]);
          return { rows: [{ id: 1 }] };
        },
        'INSERT INTO expense (name, value, recurring, date, due_date, expense_category_id, user_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id': (
          params,
        ) => {
          seenUserIds.push(params[6]);
          return { rows: [{ id: 2 }] };
        },
      });

      const dto: ImportDto = {
        rows: [
          { type: 'expense_category', name: 'Food', icon: 'Utensils' },
          { type: 'expense', name: 'Lunch', value: 12, date: '2026-07-06', category_name: 'Food' },
        ],
      };

      await reportsService.importData(7, dto);

      expect(seenUserIds.length).toBeGreaterThan(0);
      expect(seenUserIds.every((id) => id === 7)).toBe(true);
    });
  });

  describe('exportData', () => {
    it('returns all sections with user scoping', async () => {
      databaseService.query = makeRouter({
        'SELECT id, name, icon FROM expense_category WHERE user_id = $1 ORDER BY id': (params) => {
          expect(params[0]).toBe(1);
          return { rows: [{ id: 1, name: 'Food', icon: 'Utensils' }] };
        },
        'SELECT id, name, icon FROM income_source WHERE user_id = $1 ORDER BY id': (params) => {
          expect(params[0]).toBe(1);
          return { rows: [{ id: 1, name: 'Salary', icon: 'Briefcase' }] };
        },
        'SELECT id, name, value, recurring, date, due_date, expense_category_id FROM expense WHERE user_id = $1 ORDER BY date, id': (
          params,
        ) => {
          expect(params[0]).toBe(1);
          return { rows: [{ id: 1, name: 'Lunch', value: 12, recurring: false, date: '2026-07-06', due_date: null, expense_category_id: 1 }] };
        },
        'SELECT id, name, value, recurring, date, due_date, income_source_id FROM income WHERE user_id = $1 ORDER BY date, id': (
          params,
        ) => {
          expect(params[0]).toBe(1);
          return { rows: [] };
        },
        'SELECT id, name, description, value, current_value, monthly_savings, start_date, target_date FROM goal WHERE user_id = $1 ORDER BY id': () => ({
          rows: [],
        }),
        'SELECT gc.id, gc.goal_id, gc.value, gc.date, gc.observation, g.name as goal_name FROM goal_contribution gc JOIN goal g ON g.id = gc.goal_id WHERE gc.user_id = $1 ORDER BY gc.date, gc.id': () => ({
          rows: [],
        }),
        'SELECT ee.id, ee.expense_id, ee.exclusion_date, e.name as expense_name FROM expense_exclusion ee JOIN expense e ON e.id = ee.expense_id WHERE ee.user_id = $1 ORDER BY ee.exclusion_date, ee.id': () => ({
          rows: [],
        }),
        'SELECT ie.id, ie.income_id, ie.exclusion_date, i.name as income_name FROM income_exclusion ie JOIN income i ON i.id = ie.income_id WHERE ie.user_id = $1 ORDER BY ie.exclusion_date, ie.id': () => ({
          rows: [],
        }),
        'SELECT id, name, icon FROM wishlist_type WHERE user_id = $1 ORDER BY id': () => ({ rows: [] }),
        'SELECT id, name, icon FROM wishlist_saga WHERE user_id = $1 ORDER BY id': () => ({ rows: [] }),
        'SELECT w.id, w.name, w.price, w.checked, w.priority, w.quarter, w.wishlist_type_id, w.saga_id, w.created_at, wt.name as type_name, ws.name as saga_name FROM wishlist w LEFT JOIN wishlist_type wt ON wt.id = w.wishlist_type_id LEFT JOIN wishlist_saga ws ON ws.id = w.saga_id WHERE w.user_id = $1 ORDER BY w.id': () => ({
          rows: [],
        }),
      });

      const result = await reportsService.exportData(1, {});

      expect(result.expenseCategories).toHaveLength(1);
      expect(result.incomeSources).toHaveLength(1);
      expect(result.expenses).toHaveLength(1);
      expect(result.incomes).toHaveLength(0);
      expect(result.goals).toHaveLength(0);
      expect(result.wishlists).toHaveLength(0);
    });

    it('adds start and end filters to expense and income queries', async () => {
      const expenseQueries: string[] = [];
      const incomeQueries: string[] = [];
      databaseService.query = makeRouter({
        'SELECT id, name, icon FROM expense_category WHERE user_id = $1 ORDER BY id': () => ({ rows: [] }),
        'SELECT id, name, icon FROM income_source WHERE user_id = $1 ORDER BY id': () => ({ rows: [] }),
        'SELECT id, name, value, recurring, date, due_date, expense_category_id FROM expense WHERE user_id = $1 ORDER BY date, id': () => {
          expenseQueries.push('unfiltered');
          return { rows: [] };
        },
        'SELECT id, name, value, recurring, date, due_date, expense_category_id FROM expense WHERE user_id = $1 AND date >= $2 AND date <= $3 ORDER BY date, id': (
          params,
        ) => {
          expenseQueries.push('filtered');
          expect(params).toEqual([1, '2026-07-01', '2026-07-31']);
          return { rows: [] };
        },
        'SELECT id, name, value, recurring, date, due_date, income_source_id FROM income WHERE user_id = $1 ORDER BY date, id': () => {
          incomeQueries.push('unfiltered');
          return { rows: [] };
        },
        'SELECT id, name, value, recurring, date, due_date, income_source_id FROM income WHERE user_id = $1 AND date >= $2 AND date <= $3 ORDER BY date, id': () => {
          incomeQueries.push('filtered');
          return { rows: [] };
        },
        'SELECT id, name, description, value, current_value, monthly_savings, start_date, target_date FROM goal WHERE user_id = $1 ORDER BY id': () => ({
          rows: [],
        }),
        'SELECT gc.id, gc.goal_id, gc.value, gc.date, gc.observation, g.name as goal_name FROM goal_contribution gc JOIN goal g ON g.id = gc.goal_id WHERE gc.user_id = $1 ORDER BY gc.date, gc.id': () => ({
          rows: [],
        }),
        'SELECT ee.id, ee.expense_id, ee.exclusion_date, e.name as expense_name FROM expense_exclusion ee JOIN expense e ON e.id = ee.expense_id WHERE ee.user_id = $1 ORDER BY ee.exclusion_date, ee.id': () => ({
          rows: [],
        }),
        'SELECT ie.id, ie.income_id, ie.exclusion_date, i.name as income_name FROM income_exclusion ie JOIN income i ON i.id = ie.income_id WHERE ie.user_id = $1 ORDER BY ie.exclusion_date, ie.id': () => ({
          rows: [],
        }),
        'SELECT id, name, icon FROM wishlist_type WHERE user_id = $1 ORDER BY id': () => ({ rows: [] }),
        'SELECT id, name, icon FROM wishlist_saga WHERE user_id = $1 ORDER BY id': () => ({ rows: [] }),
        'SELECT w.id, w.name, w.price, w.checked, w.priority, w.quarter, w.wishlist_type_id, w.saga_id, w.created_at, wt.name as type_name, ws.name as saga_name FROM wishlist w LEFT JOIN wishlist_type wt ON wt.id = w.wishlist_type_id LEFT JOIN wishlist_saga ws ON ws.id = w.saga_id WHERE w.user_id = $1 ORDER BY w.id': () => ({
          rows: [],
        }),
      });

      await reportsService.exportData(1, { start: '2026-07-01', end: '2026-07-31' });

      expect(expenseQueries).toEqual(['filtered']);
      expect(incomeQueries).toEqual(['filtered']);
    });
  });
});
