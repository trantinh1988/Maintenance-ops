from django.test import SimpleTestCase

from app.services.building_catalog import catalog_building_status_counts


class CatalogBuildingCountTests(SimpleTestCase):
    def test_skips_buildings_that_are_not_under_a_category(self):
        rows = [
            {'id': 1, 'parent_id': None, 'building_type': 'category', 'status': 'active'},
            {'id': 2, 'parent_id': 1, 'building_type': 'zone', 'status': 'active'},
            {'id': 10, 'parent_id': 2, 'building_type': 'building', 'status': 'active'},
            {'id': 11, 'parent_id': 2, 'building_type': 'building', 'status': 'inactive'},
            {'id': 99, 'parent_id': None, 'building_type': 'building', 'status': 'active'},
        ]

        counts = catalog_building_status_counts(rows)

        self.assertEqual(counts, {'active': 1, 'inactive': 1})
