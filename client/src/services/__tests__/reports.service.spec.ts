import { reportsService, ImportRow } from '../reports.service';
import { apiService } from '../api';

jest.mock('../api', () => ({
  apiService: {
    get: jest.fn(),
    post: jest.fn(),
    put: jest.fn(),
    delete: jest.fn(),
  },
}));

describe('ReportsService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('exportData', () => {
    it('calls /reports/export without query params when no filters are provided', async () => {
      const mockData = { expenseCategories: [], expenses: [] };
      (apiService.get as jest.Mock).mockResolvedValue(mockData);

      const result = await reportsService.exportData();

      expect(result).toEqual(mockData);
      expect(apiService.get).toHaveBeenCalledWith('/reports/export');
    });

    it('appends start and end filters as query params', async () => {
      (apiService.get as jest.Mock).mockResolvedValue({});

      await reportsService.exportData({ start: '2026-07-01', end: '2026-12-01' });

      expect(apiService.get).toHaveBeenCalledWith('/reports/export?start=2026-07-01&end=2026-12-01');
    });

    it('appends category and source filters', async () => {
      (apiService.get as jest.Mock).mockResolvedValue({});

      await reportsService.exportData({ categories: '1,2', sources: '3' });

      expect(apiService.get).toHaveBeenCalledWith('/reports/export?categories=1%2C2&sources=3');
    });
  });

  describe('importData', () => {
    it('posts rows to /reports/import and returns the results', async () => {
      const mockResult = { results: ['Expense "Lunch" imported'] };
      (apiService.post as jest.Mock).mockResolvedValue(mockResult);

      const rows: ImportRow[] = [
        { type: 'expense', name: 'Lunch', value: 12, date: '2026-07-06', category_name: 'Food' },
      ];

      const result = await reportsService.importData(rows);

      expect(result).toEqual(mockResult);
      expect(apiService.post).toHaveBeenCalledWith('/reports/import', { rows });
    });

    it('sends an empty rows array payload', async () => {
      (apiService.post as jest.Mock).mockResolvedValue({ results: [] });

      await reportsService.importData([]);

      expect(apiService.post).toHaveBeenCalledWith('/reports/import', { rows: [] });
    });
  });
});
