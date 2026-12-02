import { parseCSV, parseCSVLine } from '@/app/reports/_components/ImportDataTab';

const DUMP_HEADER =
  'type,name,icon,value,recurring,date,due_date,category_name,source_name,description,current_value,monthly_savings,start_date,target_date,goal_name,observation,entity_name,entity_type,exclusion_date,checked,priority,quarter,type_name,saga_name';

describe('ImportDataTab CSV parsing', () => {
  describe('parseCSVLine', () => {
    it('splits simple comma-separated values', () => {
      expect(parseCSVLine('a,b,c')).toEqual(['a', 'b', 'c']);
    });

    it('keeps quoted commas inside a single field', () => {
      expect(parseCSVLine('a,"b,c",d')).toEqual(['a', 'b,c', 'd']);
    });

    it('unescapes doubled quotes', () => {
      expect(parseCSVLine('a,"say ""hi""",c')).toEqual(['a', 'say "hi"', 'c']);
    });
  });

  describe('parseCSV', () => {
    it('returns an empty array when there are no data rows', () => {
      expect(parseCSV('type,name')).toEqual([]);
    });

    it('parses a dump-format expense row into the correct shape', () => {
      const csv = `${DUMP_HEADER}\nexpense,Santa Ines,,38.96,false,2026-11-30,,Food,,,,,,,,,,,,,,,`;
      const rows = parseCSV(csv);

      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        type: 'expense',
        name: 'Santa Ines',
        value: 38.96,
        recurring: false,
        date: '2026-11-30',
        category_name: 'Food',
      });
    });

    it('converts value to a number and keeps decimals', () => {
      const csv = `${DUMP_HEADER}\nexpense,Aluguel,,2607.00,false,2026-11-26,,Housing,,,,,,,,,,,,,,,`;
      const rows = parseCSV(csv);

      expect(rows[0].value).toBe(2607);
    });

    it('parses quoted names containing commas', () => {
      const csv = `${DUMP_HEADER}\nexpense,"Foo, Bar & Co",,10.00,false,2026-11-26,,Food,,,,,,,,,,,,,,,`;
      const rows = parseCSV(csv);

      expect(rows[0].name).toBe('Foo, Bar & Co');
    });

    it('leaves empty optional fields undefined', () => {
      const csv = `${DUMP_HEADER}\nexpense,Unknown,,10.00,false,2026-11-26,,,,,,,,,,,,,,,,`;
      const rows = parseCSV(csv);

      expect(rows[0].category_name).toBeUndefined();
      expect(rows[0].due_date).toBeUndefined();
    });

    it('parses a full import file with multiple rows', () => {
      const csv = [
        DUMP_HEADER,
        'expense,Santa Ines,,38.96,false,2026-11-30,,Food,,,,,,,,,,,,,,,',
        'expense,Aluguel,,2607.00,false,2026-11-26,,Housing,,,,,,,,,,,,,,,',
        'expense,Fatura,,1533.07,false,2026-10-25,,Credit Card,,,,,,,,,,,,,,,',
      ].join('\n');

      const rows = parseCSV(csv);

      expect(rows).toHaveLength(3);
      expect(rows.map((r) => r.type)).toEqual(['expense', 'expense', 'expense']);
      expect(rows[1].category_name).toBe('Housing');
      expect(rows[2].value).toBe(1533.07);
    });
  });
});
