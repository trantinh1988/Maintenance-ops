"""
Pagination classes dùng toàn cục cho project.
Được tham chiếu từ settings.REST_FRAMEWORK['DEFAULT_PAGINATION_CLASS'].
"""
from rest_framework.pagination import PageNumberPagination


class StandardResultsPagination(PageNumberPagination):
    """
    Phân trang mặc định: PAGE_SIZE=20, cho phép client thay đổi qua ?page_size=N
    nhưng bị khóa cứng tối đa 100 bản ghi mỗi trang để bảo vệ database.
    """
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100
