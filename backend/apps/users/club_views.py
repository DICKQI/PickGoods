from __future__ import annotations

from decimal import Decimal, InvalidOperation

from django.core.files.base import ContentFile
from django.db import transaction
from django.db.models import BooleanField, Case, Count, Exists, F, IntegerField, Max, Min, OuterRef, Prefetch, Q, Subquery, UUIDField, Value, When
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.goods.models import (
    Category,
    Character,
    ClubCatalogItem,
    ClubCatalogImage,
    ClubGoodsImportEvent,
    ClubGoodsOrigin,
    Goods,
    GuziImage,
    IP,
    Theme,
    ThemeImage,
    ThemeTemplate,
)
from apps.goods.serializers.goods import GoodsDetailSerializer
from apps.goods.utils import compress_image
from apps.gamification.constants import ELIGIBLE_GOODS_STATUSES
from core.permissions import IsClubAccount, IsCollectorAccount, is_admin

from .club_serializers import (
    ClubAvatarUploadSerializer,
    ClubCatalogBatchRequestSerializer,
    ClubCatalogReorderSerializer,
    ClubCatalogImageSerializer,
    ClubCatalogItemSerializer,
    ClubCatalogPublicSerializer,
    ClubDirectorySerializer,
    ClubImportSerializer,
    ClubImportTemplateSerializer,
    ClubFavoriteSerializer,
    ClubPopularitySerializer,
    ClubPopularityResponseSerializer,
    ClubPublicDetailSerializer,
    ClubSerializer,
)
from .models import Club, ClubFavorite, User
from .club_recommendation import rank_club_ids


class ClubPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = "page_size"
    max_page_size = 100

    def get_paginated_response(self, data):
        return Response({
            "count": self.page.paginator.count,
            "page": self.page.number,
            "page_size": self.page.paginator.per_page,
            "next": self.page.next_page_number() if self.page.has_next() else None,
            "previous": self.page.previous_page_number() if self.page.has_previous() else None,
            "results": data,
        })


CLUB_DIRECTORY_PREVIEW_LIMIT = 5
CLUB_GOODS_ORDERINGS = {"default", "newest", "oldest", "price_asc", "price_desc"}
CLUB_LIST_ORDERINGS = {"name", "recommended"}


def _public_club_queryset():
    return Club.objects.select_related("user").filter(
        user__account_type=User.ACCOUNT_TYPE_CLUB,
        user__approval_status=User.APPROVAL_APPROVED,
        user__is_active=True,
        deleted_at__isnull=True,
    ).order_by("name", "id")


def _can_view_imported_state(user) -> bool:
    return bool(
        getattr(user, "is_authenticated", False)
        and (
            getattr(user, "account_type", None) == User.ACCOUNT_TYPE_COLLECTOR
            or is_admin(user)
        )
    )


def _collector_origin_queryset(user):
    return ClubGoodsOrigin.objects.filter(
        collector=user,
        source_item=OuterRef("pk"),
        personal_goods__isnull=False,
    )


def _public_catalog_queryset(club, user):
    public_ip_queryset = IP.objects.annotate(
        character_count=Count("characters", distinct=True),
    ).prefetch_related("keywords")
    public_character_queryset = Character.objects.prefetch_related(
        Prefetch("ip", queryset=public_ip_queryset),
    )
    queryset = ClubCatalogItem.objects.filter(
        club=club,
        publication_status=ClubCatalogItem.PUBLICATION_LISTED,
    ).select_related("club", "category", "theme").prefetch_related(
        Prefetch("ip", queryset=public_ip_queryset),
        Prefetch("characters", queryset=public_character_queryset),
        "additional_photos",
    )
    if _can_view_imported_state(user):
        origins = _collector_origin_queryset(user)
        return queryset.annotate(
            collector_imported=Exists(origins),
            collector_imported_quantity=Subquery(
                origins.values("personal_goods__quantity")[:1]
            ),
            collector_imported_goods_id=Subquery(
                origins.values("personal_goods_id")[:1]
            ),
        )
    return queryset.annotate(
        collector_imported=Value(False, output_field=BooleanField()),
        collector_imported_quantity=Value(None, output_field=IntegerField()),
        collector_imported_goods_id=Value(None, output_field=UUIDField()),
    )


def _positive_int_param(request, name):
    raw_value = request.query_params.get(name)
    if raw_value in (None, ""):
        return None
    try:
        value = int(raw_value)
    except (TypeError, ValueError):
        raise ValidationError({name: "必须是正整数"})
    if value <= 0:
        raise ValidationError({name: "必须是正整数"})
    return value


def _decimal_param(request, name):
    raw_value = request.query_params.get(name)
    if raw_value in (None, ""):
        return None
    try:
        value = Decimal(str(raw_value))
    except (InvalidOperation, TypeError, ValueError):
        raise ValidationError({name: "必须是有效价格"})
    if not value.is_finite() or value < 0:
        raise ValidationError({name: "必须是大于或等于 0 的有效价格"})
    return value


def _category_descendant_ids(category_id):
    rows = list(Category.objects.values_list("id", "parent_id"))
    if not any(row_id == category_id for row_id, _ in rows):
        return []
    children_by_parent = {}
    for row_id, parent_id in rows:
        children_by_parent.setdefault(parent_id, []).append(row_id)
    descendants = []
    stack = [category_id]
    while stack:
        current = stack.pop()
        descendants.append(current)
        stack.extend(children_by_parent.get(current, ()))
    return descendants


def _copy_theme_for_user(source_theme: Theme, user):
    """主题是用户私有数据，导入时按名称复用或复制。"""
    theme = Theme.objects.filter(user=user, name=source_theme.name).first()
    if theme:
        return theme
    theme = Theme.objects.create(user=user, name=source_theme.name, description=source_theme.description)
    for image in source_theme.images.all():
        image.image.open("rb")
        copied = ThemeImage(theme=theme, label=image.label)
        copied.image.save(image.image.name.rsplit("/", 1)[-1], ContentFile(image.image.read()), save=True)
    source_template = getattr(source_theme, "template", None)
    if source_template:
        ThemeTemplate.objects.create(
            theme=theme, user=user, ip=source_template.ip,
            is_official=source_template.is_official,
            notes=source_template.notes,
        )
    return theme


def _copy_catalog_media(
    source: ClubCatalogItem,
    target: Goods,
    additional_photos=None,
    photo_labels=None,
):
    if source.main_photo and source.main_photo.name:
        source.main_photo.open("rb")
        target.main_photo.save(
            f"club_{source.id}_{source.main_photo.name.rsplit('/', 1)[-1]}",
            ContentFile(source.main_photo.read()),
            save=True,
        )
    if additional_photos is None:
        additional_photos = source.additional_photos.order_by("id")
    for index, photo in enumerate(additional_photos, start=1):
        photo.image.open("rb")
        label = (photo_labels or {}).get(str(photo.id), photo.label)
        copied = GuziImage(guzi=target, label=label, order=index)
        copied.image.save(photo.image.name.rsplit("/", 1)[-1], ContentFile(photo.image.read()), save=True)


def _catalog_snapshot(item: ClubCatalogItem) -> dict:
    return {
        "id": str(item.id),
        "club_id": item.club_id,
        "club_name": item.club.name,
        "name": item.name,
        "description": item.description,
        "ip": {"id": item.ip_id, "name": item.ip.name},
        "category": {"id": item.category_id, "name": item.category.name},
        "theme": {"id": item.theme_id, "name": item.theme.name} if item.theme else None,
        "characters": [
            {"id": character.id, "name": character.name}
            for character in item.characters.all()
        ],
        "public_price": str(item.public_price) if item.public_price is not None else None,
        "is_official": item.is_official,
        "publication_status": item.publication_status,
        "main_photo": item.main_photo.name if item.main_photo else None,
        "additional_photos": [
            {"id": photo.id, "name": photo.image.name, "label": photo.label}
            for photo in item.additional_photos.all()
        ],
        "captured_at": timezone.now().isoformat(),
    }


class ClubViewSet(viewsets.GenericViewSet):
    queryset = _public_club_queryset()
    pagination_class = ClubPagination
    parser_classes = (MultiPartParser, FormParser, JSONParser)

    def get_throttles(self):
        scopes = {
            "list": "club_public_read",
            "retrieve": "club_public_read",
            "goods": "club_public_read",
            "goods_facets": "club_public_read",
            "favorite": "club_write",
            "favorites": "club_write",
            "me": "club_manage",
            "avatar": "club_manage",
            "popularity": "club_manage",
        }
        # Future actions are private/manage by default and must opt in to public access.
        self.throttle_scope = scopes.get(self.action, "club_manage")
        return super().get_throttles()

    def get_permissions(self):
        if self.action in ("list", "retrieve", "goods", "goods_facets"):
            return [AllowAny()]
        if self.action in ("me", "avatar", "popularity"):
            return [IsAuthenticated(), IsClubAccount()]
        if self.action in ("favorite", "favorites"):
            return [IsAuthenticated(), IsCollectorAccount()]
        return [IsAuthenticated()]

    def list(self, request):
        queryset = self.get_queryset().annotate(
            listed_goods_count=Count(
                "catalog_items",
                filter=Q(catalog_items__publication_status=ClubCatalogItem.PUBLICATION_LISTED),
                distinct=True,
            )
        )
        keyword = (request.query_params.get("search") or "").strip()
        if keyword:
            queryset = queryset.filter(Q(name__icontains=keyword) | Q(description__icontains=keyword))

        ordering = (request.query_params.get("ordering") or "name").strip().lower()
        if ordering not in CLUB_LIST_ORDERINGS:
            raise ValidationError({"ordering": "不支持的排序方式"})
        seed = (request.query_params.get("recommendation_seed") or "").strip()
        if seed and ordering != "recommended":
            raise ValidationError({"recommendation_seed": "仅推荐排序支持推荐种子"})
        if ordering == "recommended":
            if not seed or len(seed) > 64 or not all(
                ("a" <= character <= "z")
                or ("A" <= character <= "Z")
                or ("0" <= character <= "9")
                or character in "_-"
                for character in seed
            ):
                raise ValidationError({"recommendation_seed": "推荐排序必须提供 1-64 位字母、数字、下划线或连字符组成的种子"})
            if keyword:
                raise ValidationError({"ordering": "搜索时不支持推荐排序"})
            candidate_ids = list(queryset.values_list("id", flat=True))
            ranked_ids = rank_club_ids(candidate_ids, request.user, seed)
            if ranked_ids:
                queryset = queryset.filter(pk__in=ranked_ids).order_by(
                    Case(
                        *[When(pk=club_id, then=position) for position, club_id in enumerate(ranked_ids)],
                        output_field=IntegerField(),
                    )
                )
            else:
                queryset = queryset.none()
        else:
            queryset = queryset.order_by("name", "id")
        page = self.paginate_queryset(queryset)
        page_clubs = list(page or [])
        preview_by_club = {}
        club_ids = [club.id for club in page_clubs]
        if club_ids:
            preview_queryset = ClubCatalogItem.objects.filter(
                club_id__in=club_ids,
                publication_status=ClubCatalogItem.PUBLICATION_LISTED,
            ).prefetch_related(
                Prefetch(
                    "additional_photos",
                    queryset=ClubCatalogImage.objects.order_by("id"),
                    to_attr="directory_additional_photos",
                )
            ).order_by("club_id", "-created_at", "-updated_at", "id")
            for item in preview_queryset:
                items = preview_by_club.setdefault(item.club_id, [])
                if len(items) < CLUB_DIRECTORY_PREVIEW_LIMIT:
                    items.append(item)
        for club in page_clubs:
            club.directory_preview_goods = preview_by_club.get(club.id, [])
        serializer = ClubDirectorySerializer(page_clubs, many=True, context={"request": request})
        return self.get_paginated_response(serializer.data)

    def retrieve(self, request, pk=None):
        club = get_object_or_404(self.get_queryset(), pk=pk)
        return Response(ClubPublicDetailSerializer(club, context={"request": request}).data)

    @action(detail=True, methods=["put", "delete"], url_path="favorite")
    def favorite(self, request, pk=None):
        club = get_object_or_404(self.get_queryset(), pk=pk)
        if request.method.lower() == "put":
            _, created = ClubFavorite.objects.get_or_create(user=request.user, club=club)
            payload = ClubPublicDetailSerializer(club, context={"request": request}).data
            return Response(payload, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)
        ClubFavorite.objects.filter(user=request.user, club=club).delete()
        return Response(ClubPublicDetailSerializer(club, context={"request": request}).data)

    @action(detail=False, methods=["get"], url_path="me/favorites")
    def favorites(self, request):
        queryset = ClubFavorite.objects.filter(
            user=request.user,
            club__user__account_type=User.ACCOUNT_TYPE_CLUB,
            club__user__approval_status=User.APPROVAL_APPROVED,
            club__user__is_active=True,
            club__deleted_at__isnull=True,
        ).select_related("club", "club__user").order_by("-created_at", "-id")
        page = self.paginate_queryset(queryset)
        serializer = ClubFavoriteSerializer(page, many=True, context={"request": request})
        return self.get_paginated_response(serializer.data)

    @action(detail=False, methods=["get", "patch"], url_path="me")
    def me(self, request):
        club = get_object_or_404(Club, user=request.user, deleted_at__isnull=True)
        if request.method.lower() == "patch":
            serializer = ClubSerializer(club, data=request.data, partial=True, context={"request": request})
            serializer.is_valid(raise_exception=True)
            serializer.save()
        return Response(ClubSerializer(club, context={"request": request}).data)

    @action(detail=False, methods=["post"], url_path="me/avatar", parser_classes=[MultiPartParser, FormParser])
    def avatar(self, request):
        club = get_object_or_404(Club, user=request.user, deleted_at__isnull=True)
        serializer = ClubAvatarUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        image = serializer.validated_data["avatar"]
        compressed = compress_image(image, max_size_kb=300)
        club.avatar = compressed or image
        club.save(update_fields=["avatar", "updated_at"])
        return Response(ClubSerializer(club, context={"request": request}).data)

    @action(detail=True, methods=["get"], url_path="goods")
    def goods(self, request, pk=None):
        club = get_object_or_404(self.get_queryset(), pk=pk)
        queryset = _public_catalog_queryset(club, request.user)

        imported_filter = (request.query_params.get("imported") or "").strip().lower()
        if imported_filter not in {"", "all", "imported", "unimported"}:
            raise ValidationError({"imported": "必须是 all、imported 或 unimported"})
        if imported_filter == "imported":
            queryset = queryset.filter(collector_imported=True)
        elif imported_filter == "unimported":
            queryset = queryset.filter(collector_imported=False)

        ip_id = _positive_int_param(request, "ip")
        character_id = _positive_int_param(request, "character")
        category_id = _positive_int_param(request, "category")
        theme_id = _positive_int_param(request, "theme")
        price_min = _decimal_param(request, "price_min")
        price_max = _decimal_param(request, "price_max")
        if price_min is not None and price_max is not None and price_min > price_max:
            raise ValidationError({"price_max": "最高价不能低于最低价"})

        if ip_id is not None:
            queryset = queryset.filter(ip_id=ip_id)
        if character_id is not None:
            queryset = queryset.filter(characters__id=character_id)
        if category_id is not None:
            queryset = queryset.filter(category_id__in=_category_descendant_ids(category_id))
        if theme_id is not None:
            queryset = queryset.filter(theme_id=theme_id)
        if price_min is not None:
            queryset = queryset.filter(public_price__isnull=False, public_price__gte=price_min)
        if price_max is not None:
            queryset = queryset.filter(public_price__isnull=False, public_price__lte=price_max)

        keyword = (request.query_params.get("search") or "").strip()
        if keyword:
            queryset = queryset.filter(
                Q(name__icontains=keyword)
                | Q(ip__name__icontains=keyword)
                | Q(ip__keywords__value__icontains=keyword)
                | Q(characters__name__icontains=keyword)
                | Q(category__name__icontains=keyword)
                | Q(category__path_name__icontains=keyword)
                | Q(theme__name__icontains=keyword)
            )

        ordering = (request.query_params.get("ordering") or "default").strip().lower()
        if ordering not in CLUB_GOODS_ORDERINGS:
            raise ValidationError({"ordering": "不支持的排序方式"})
        ordering_fields = {
            "default": ("order", "-created_at", "id"),
            "newest": ("-created_at", "id"),
            "oldest": ("created_at", "id"),
            "price_asc": (F("public_price").asc(nulls_last=True), "order", "id"),
            "price_desc": (F("public_price").desc(nulls_last=True), "order", "id"),
        }
        queryset = queryset.distinct().order_by(*ordering_fields[ordering])
        page = self.paginate_queryset(queryset)
        serializer = ClubCatalogPublicSerializer(page, many=True, context={"request": request})
        return self.get_paginated_response(serializer.data)

    @action(detail=True, methods=["get"], url_path="goods/facets")
    def goods_facets(self, request, pk=None):
        club = get_object_or_404(self.get_queryset(), pk=pk)
        base_queryset = ClubCatalogItem.objects.filter(
            club=club,
            publication_status=ClubCatalogItem.PUBLICATION_LISTED,
        )

        ips = [
            {"id": row["ip_id"], "name": row["ip__name"], "count": row["count"]}
            for row in base_queryset.values("ip_id", "ip__name")
            .annotate(count=Count("id", distinct=True))
            .order_by("ip__order", "ip__name", "ip_id")
        ]
        characters = [
            {
                "id": row["characters__id"],
                "name": row["characters__name"],
                "ip_id": row["characters__ip_id"],
                "count": row["count"],
            }
            for row in base_queryset.exclude(characters__id__isnull=True)
            .values("characters__id", "characters__name", "characters__ip_id")
            .annotate(count=Count("id", distinct=True))
            .order_by("characters__name", "characters__id")
        ]
        themes = [
            {"id": row["theme_id"], "name": row["theme__name"], "count": row["count"]}
            for row in base_queryset.exclude(theme_id__isnull=True)
            .values("theme_id", "theme__name")
            .annotate(count=Count("id", distinct=True))
            .order_by("theme__name", "theme_id")
        ]

        direct_category_counts = {
            row["category_id"]: row["count"]
            for row in base_queryset.values("category_id").annotate(count=Count("id", distinct=True))
        }
        all_categories = list(Category.objects.only("id", "name", "path_name", "parent_id", "order"))
        category_by_id = {category.id: category for category in all_categories}
        category_counts = {}
        for category_id, count in direct_category_counts.items():
            current_id = category_id
            visited = set()
            while current_id is not None and current_id not in visited:
                visited.add(current_id)
                category_counts[current_id] = category_counts.get(current_id, 0) + count
                current = category_by_id.get(current_id)
                current_id = current.parent_id if current else None
        categories = [
            {
                "id": category.id,
                "name": category.name,
                "path_name": category.path_name or category.name,
                "parent": category.parent_id,
                "count": category_counts[category.id],
            }
            for category in sorted(
                (category_by_id[category_id] for category_id in category_counts if category_id in category_by_id),
                key=lambda item: (item.order, item.path_name or item.name, item.id),
            )
        ]
        price_bounds = base_queryset.aggregate(min=Min("public_price"), max=Max("public_price"))
        payload = {
            "ips": ips,
            "characters": characters,
            "categories": categories,
            "themes": themes,
            "price_bounds": {
                "min": str(price_bounds["min"]) if price_bounds["min"] is not None else None,
                "max": str(price_bounds["max"]) if price_bounds["max"] is not None else None,
            },
        }
        if _can_view_imported_state(request.user):
            imported_count = ClubGoodsOrigin.objects.filter(
                collector=request.user,
                source_item__in=base_queryset,
                personal_goods__isnull=False,
            ).count()
            payload["imported_counts"] = {
                "imported": imported_count,
                "unimported": max(base_queryset.count() - imported_count, 0),
            }
        return Response(payload)

    @action(detail=False, methods=["get"], url_path="me/popularity")
    def popularity(self, request):
        club = get_object_or_404(Club, user=request.user, deleted_at__isnull=True)
        queryset = ClubCatalogItem.objects.filter(club=club).annotate(
            intended_user_count=Count(
                "goods_origins__collector",
                filter=(
                    Q(goods_origins__collector__account_type=User.ACCOUNT_TYPE_COLLECTOR)
                    & ~Q(goods_origins__collector__role__name__iexact="Admin")
                    & Q(goods_origins__personal_goods__status="intended")
                ),
                distinct=True,
            ),
            acquired_user_count=Count(
                "goods_origins__collector",
                filter=(
                    Q(goods_origins__collector__account_type=User.ACCOUNT_TYPE_COLLECTOR)
                    & ~Q(goods_origins__collector__role__name__iexact="Admin")
                    & Q(goods_origins__personal_goods__status__in=("in_cabinet", "outdoor", "sold"))
                ),
                distinct=True,
            ),
        )
        status_filter = (request.query_params.get("status") or "").strip()
        if status_filter in {choice[0] for choice in ClubCatalogItem.PUBLICATION_STATUS_CHOICES}:
            queryset = queryset.filter(publication_status=status_filter)
        keyword = (request.query_params.get("search") or "").strip()
        if keyword:
            queryset = queryset.filter(
                Q(name__icontains=keyword)
                | Q(ip__name__icontains=keyword)
                | Q(category__name__icontains=keyword)
            ).distinct()
        sort = request.query_params.get("sort", "order")
        sort_map = {
            "order": ("order", "-created_at"),
            "name": ("name", "id"),
            "intended": ("-intended_user_count", "order", "-created_at"),
            "acquired": ("-acquired_user_count", "order", "-created_at"),
        }
        queryset = queryset.order_by(*sort_map.get(sort, sort_map["order"]))
        items = list(queryset)
        data = ClubPopularitySerializer([
            {
                "goods_id": item.id,
                "goods_name": item.name,
                "intended_user_count": item.intended_user_count,
                "acquired_user_count": item.acquired_user_count,
            }
            for item in items
        ], many=True).data
        summary = {
            "total": len(items),
            "listed": sum(item.publication_status == ClubCatalogItem.PUBLICATION_LISTED for item in items),
            "draft": sum(item.publication_status == ClubCatalogItem.PUBLICATION_DRAFT for item in items),
            "unlisted": sum(item.publication_status == ClubCatalogItem.PUBLICATION_UNLISTED for item in items),
            "intended_user_count": sum(item.intended_user_count for item in items),
            "acquired_user_count": sum(item.acquired_user_count for item in items),
        }
        # Keep the response explicit for API clients while exposing status on each row.
        for payload, item in zip(data, items):
            payload["publication_status"] = item.publication_status
        return Response(ClubPopularityResponseSerializer({"items": data, "summary": summary}).data)


class ClubCatalogManagementViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated, IsClubAccount]
    throttle_scope = "club_manage"
    parser_classes = (MultiPartParser, FormParser, JSONParser)
    pagination_class = ClubPagination
    serializer_class = ClubCatalogItemSerializer

    def _club(self):
        return get_object_or_404(
            Club,
            user=self.request.user,
            deleted_at__isnull=True,
        )

    def get_queryset(self):
        return ClubCatalogItem.objects.filter(
            club__user=self.request.user,
            club__deleted_at__isnull=True,
        ).select_related(
            "club", "ip", "category", "theme"
        ).prefetch_related("characters__ip", "additional_photos")

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context["club"] = self._club()
        return context

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        keyword = (request.query_params.get("search") or "").strip()
        if keyword:
            queryset = queryset.filter(
                Q(name__icontains=keyword)
                | Q(ip__name__icontains=keyword)
                | Q(category__name__icontains=keyword)
            ).distinct()
        theme_id = _positive_int_param(request, "theme")
        if theme_id is not None:
            queryset = queryset.filter(theme_id=theme_id)
        summary = {
            "total": queryset.count(),
            "listed": queryset.filter(publication_status=ClubCatalogItem.PUBLICATION_LISTED).count(),
            "draft": queryset.filter(publication_status=ClubCatalogItem.PUBLICATION_DRAFT).count(),
            "unlisted": queryset.filter(publication_status=ClubCatalogItem.PUBLICATION_UNLISTED).count(),
        }
        status_filter = (request.query_params.get("status") or "").strip()
        if status_filter in {choice[0] for choice in ClubCatalogItem.PUBLICATION_STATUS_CHOICES}:
            queryset = queryset.filter(publication_status=status_filter)
        sort = request.query_params.get("sort", "order")
        sort_map = {
            "order": ("order", "-created_at"),
            "name": ("name", "id"),
            "created": ("-created_at", "id"),
        }
        queryset = queryset.order_by(*sort_map.get(sort, sort_map["order"]))
        page = self.paginate_queryset(queryset)
        serializer = self.get_serializer(page, many=True)
        response = self.get_paginated_response(serializer.data)
        response.data["summary"] = summary
        return response

    def perform_create(self, serializer):
        club = self._club()
        min_order = ClubCatalogItem.objects.filter(club=club).aggregate(min_order=Min("order"))["min_order"]
        serializer.save(club=club, order=(min_order or 0) - 1000)

    def _validate_batch_items(self, request, allowed_statuses, operation_label):
        serializer = ClubCatalogBatchRequestSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        goods_ids = serializer.validated_data["goods_ids"]
        items = list(
            self.get_queryset()
            .select_for_update()
            .filter(id__in=goods_ids)
        )
        item_by_id = {item.id: item for item in items}
        invalid_ids = [str(goods_id) for goods_id in goods_ids if goods_id not in item_by_id]
        invalid_ids.extend(
            str(goods_id)
            for goods_id in goods_ids
            if goods_id in item_by_id and item_by_id[goods_id].publication_status not in allowed_statuses
        )
        if invalid_ids:
            return None, Response(
                {
                    "code": "club_goods_batch_invalid",
                    "detail": f"所选谷子中包含不存在、非本社团或不符合{operation_label}要求的条目",
                    "invalid_ids": invalid_ids,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        return items, None

    @action(detail=False, methods=["post"], url_path="batch-delete")
    def batch_delete(self, request):
        with transaction.atomic():
            items, error = self._validate_batch_items(
                request,
                {
                    ClubCatalogItem.PUBLICATION_DRAFT,
                    ClubCatalogItem.PUBLICATION_UNLISTED,
                },
                "批量删除",
            )
            if error is not None:
                return error
            deleted_ids = [str(item.id) for item in items]
            ClubCatalogItem.objects.filter(id__in=[item.id for item in items]).delete()
        return Response({"deleted_count": len(deleted_ids), "deleted_ids": deleted_ids})

    @action(detail=False, methods=["post"], url_path="batch-unlist")
    def batch_unlist(self, request):
        with transaction.atomic():
            items, error = self._validate_batch_items(
                request,
                {ClubCatalogItem.PUBLICATION_LISTED},
                "批量下架",
            )
            if error is not None:
                return error
            updated_ids = [str(item.id) for item in items]
            now = timezone.now()
            for item in items:
                item.publication_status = ClubCatalogItem.PUBLICATION_UNLISTED
                item.publish_at = None
                item.publish_failed_at = None
                item.publish_error = None
                item.updated_at = now
            ClubCatalogItem.objects.bulk_update(
                items, ["publication_status", "publish_at", "publish_failed_at", "publish_error", "updated_at"]
            )
        return Response({"updated_count": len(updated_ids), "updated_ids": updated_ids})

    @action(detail=False, methods=["post"], url_path="reorder")
    def reorder(self, request):
        serializer = ClubCatalogReorderSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        goods_ids = serializer.validated_data["goods_ids"]
        with transaction.atomic():
            items = list(self.get_queryset().select_for_update().filter(id__in=goods_ids))
            item_by_id = {item.id: item for item in items}
            if len(items) != len(goods_ids):
                invalid_ids = [str(goods_id) for goods_id in goods_ids if goods_id not in item_by_id]
                return Response({"detail": "排序列表包含不存在或不属于本社团的谷子", "invalid_ids": invalid_ids}, status=status.HTTP_400_BAD_REQUEST)
            now = timezone.now()
            for index, goods_id in enumerate(goods_ids):
                item_by_id[goods_id].order = index * 1000
                item_by_id[goods_id].updated_at = now
            ClubCatalogItem.objects.bulk_update(items, ["order", "updated_at"])
        return Response({"updated_count": len(goods_ids), "goods_ids": [str(goods_id) for goods_id in goods_ids]})

    @action(detail=True, methods=["post"], url_path="upload-main-photo", parser_classes=[MultiPartParser, FormParser])
    def upload_main_photo(self, request, pk=None):
        item = self.get_object()
        image = request.FILES.get("main_photo")
        if not image:
            return Response({"detail": "请提供 main_photo 文件"}, status=status.HTTP_400_BAD_REQUEST)
        compressed = compress_image(image, max_size_kb=300)
        item.main_photo = compressed or image
        item.save(update_fields=["main_photo", "updated_at"])
        return Response(self.get_serializer(item).data)

    @action(detail=True, methods=["post"], url_path="upload-additional-photos", parser_classes=[MultiPartParser, FormParser])
    def upload_additional_photos(self, request, pk=None):
        item = self.get_object()
        files = request.FILES.getlist("additional_photos")
        if not files:
            return Response({"detail": "请至少提供一张 additional_photos 图片"}, status=status.HTTP_400_BAD_REQUEST)
        label = request.data.get("label") or None
        for image in files:
            compressed = compress_image(image, max_size_kb=300)
            photo = ClubCatalogImage.objects.create(item=item, label=label)
            photo.image.save(image.name, compressed or image, save=True)
        return Response(self.get_serializer(item).data)

    @action(
        detail=True,
        methods=["delete"],
        url_path=r"additional-photos/(?P<photo_id>\d+)",
    )
    def delete_additional_photo(self, request, pk=None, photo_id=None):
        item = self.get_object()
        photo = get_object_or_404(ClubCatalogImage, pk=photo_id, item=item)
        photo.delete()
        return Response(self.get_serializer(item).data)


class ClubGoodsImportTemplateView(APIView):
    permission_classes = [IsAuthenticated]
    throttle_scope = "club_import"

    def get(self, request, pk, goods_id):
        if getattr(request.user, "account_type", None) != User.ACCOUNT_TYPE_COLLECTOR and not is_admin(request.user):
            return Response({"detail": "只有吃谷人可以导入社团谷子"}, status=status.HTTP_403_FORBIDDEN)
        club = get_object_or_404(_public_club_queryset(), pk=pk)
        source = get_object_or_404(
            ClubCatalogItem.objects.select_related("club", "ip", "category", "theme").prefetch_related(
                "characters__ip", "additional_photos"
            ),
            pk=goods_id,
            club=club,
            publication_status=ClubCatalogItem.PUBLICATION_LISTED,
        )
        existing_origin = ClubGoodsOrigin.objects.filter(
            collector=request.user, source_item=source
        ).select_related("personal_goods").first()
        existing_goods = existing_origin.personal_goods if existing_origin else None
        payload = {
            "source_item_id": source.id,
            "source": source,
            "defaults": {
                "name": source.name,
                "ip_id": source.ip_id,
                "category_id": source.category_id,
                "character_ids": list(source.characters.values_list("id", flat=True)),
                # Theme rows are private to their owner; expose a name for the
                # collector-side personal theme rather than an unusable club id.
                "theme_id": None,
                "theme_name": source.theme.name if source.theme else None,
                "price": str(source.public_price) if source.public_price is not None else None,
                "purchase_date": None,
                "notes": "",
                "quantity": 1,
                "is_official": False,
                "status": "intended",
                # 社团目录本身没有店铺概念；导入页沿用谷子表单，这三个字段
                # 由吃谷人自己填写，所以默认给空值占位。
                "shop_platform": "",
                "shop_name": "",
                "shop_url": None,
            },
            "existing": {
                "goods_id": str(existing_goods.id),
                "quantity": existing_goods.quantity,
            } if existing_goods else None,
        }
        return Response(ClubImportTemplateSerializer(payload, context={"request": request}).data)


class ClubGoodsImportView(viewsets.ViewSet):
    permission_classes = [IsAuthenticated]
    throttle_scope = "club_import"

    def import_goods(self, request, goods_id=None):
        serializer = ClubImportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        target_user = request.user
        if getattr(target_user, "account_type", None) != User.ACCOUNT_TYPE_COLLECTOR and not is_admin(target_user):
            return Response({"detail": "只有吃谷人可以导入社团谷子"}, status=status.HTTP_403_FORBIDDEN)
        values = serializer.validated_data

        with transaction.atomic():
            source = get_object_or_404(
                ClubCatalogItem.objects.select_for_update()
                .select_related("club", "ip", "category", "theme")
                .prefetch_related(
                    "characters",
                    "additional_photos",
                    "theme__images",
                    "theme__template",
                ),
                pk=goods_id,
                club__user__account_type=User.ACCOUNT_TYPE_CLUB,
                club__user__approval_status=User.APPROVAL_APPROVED,
                club__user__is_active=True,
                publication_status=ClubCatalogItem.PUBLICATION_LISTED,
            )
            existing_origin = (
                ClubGoodsOrigin.objects.select_for_update()
                .filter(collector=target_user, source_item=source)
                .select_related("personal_goods")
                .first()
            )
            existing = (
                Goods.objects.select_for_update().get(pk=existing_origin.personal_goods_id)
                if existing_origin and existing_origin.personal_goods_id
                else None
            )
            if existing and not values["confirm_duplicate"]:
                return Response(
                    {
                        "code": "club_goods_already_imported",
                        "detail": "谷仓内已有同一社团的同一个，是否增加数量",
                        "goods": GoodsDetailSerializer(
                            existing,
                            context={"request": request},
                        ).data,
                    },
                    status=status.HTTP_409_CONFLICT,
                )
            snapshot = _catalog_snapshot(source)
            source_photo_ids = values.get("source_photo_ids")
            source_photo_labels = values.get("source_photo_labels") or {}
            source_photos = None
            if source_photo_ids is not None:
                photos_by_id = {
                    photo.id: photo
                    for photo in source.additional_photos.order_by("id")
                }
                missing_photo_ids = [
                    photo_id
                    for photo_id in source_photo_ids
                    if photo_id not in photos_by_id
                ]
                if missing_photo_ids:
                    return Response(
                        {
                            "source_photo_ids": (
                                "以下来源图片不存在或不属于该条目: "
                                f"{missing_photo_ids}"
                            )
                        },
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                source_photos = [
                    photos_by_id[photo_id]
                    for photo_id in source_photo_ids
                ]
            if existing:
                existing.quantity += 1
                update_fields = ["quantity", "updated_at"]
                # 合并时只在原值为空时补写店铺字段：不覆盖用户此前录入的内容，
                # 但也不让这次填写的店铺信息白白丢掉。
                incoming_shop = {
                    "shop_platform": values.get("shop_platform") or "",
                    "shop_name": values.get("shop_name") or "",
                    "shop_url": values.get("shop_url"),
                }
                for field, incoming in incoming_shop.items():
                    if incoming and not getattr(existing, field, ""):
                        setattr(existing, field, incoming)
                        update_fields.append(field)
                existing.save(update_fields=update_fields)
                existing_origin.updated_at = timezone.now()
                existing_origin.save(update_fields=["updated_at"])
                ClubGoodsImportEvent.objects.create(
                    origin=existing_origin,
                    operation=ClubGoodsImportEvent.OPERATION_MERGED,
                    quantity_added=1,
                    source_snapshot=snapshot,
                    goods_snapshot=GoodsDetailSerializer(existing, context={"request": request}).data,
                    effective_at=(
                        timezone.now()
                        if existing.status in ELIGIBLE_GOODS_STATUSES
                        else None
                    ),
                )
                result = existing
                response_status = status.HTTP_200_OK
                merged = True
            else:
                theme_was_provided = "theme_id" in values
                theme = values.get("theme_id")
                if not theme_was_provided and source.theme_id:
                    theme = _copy_theme_for_user(source.theme, target_user)
                elif theme is not None and theme.user_id != target_user.id and not is_admin(target_user):
                    return Response({"detail": "主题不属于当前用户"}, status=status.HTTP_400_BAD_REQUEST)
                result = Goods.objects.create(
                    user=target_user,
                    name=values.get("name", source.name),
                    ip=values.get("ip_id", source.ip),
                    category=values.get("category_id", source.category),
                    theme=theme,
                    quantity=values.get("quantity", 1),
                    price=values.get("price", source.public_price),
                    purchase_date=values.get("purchase_date"),
                    is_official=False,
                    status=values["status"],
                    notes=values.get("notes") or "",
                    shop_platform=values.get("shop_platform") or "",
                    shop_name=values.get("shop_name") or "",
                    shop_url=values.get("shop_url"),
                    order=(Goods.objects.filter(user=target_user).aggregate(min_order=Min("order"))["min_order"] or 0) - 1000,
                )
                result.characters.set(values.get("character_ids") or source.characters.all())
                _copy_catalog_media(
                    source,
                    result,
                    source_photos,
                    source_photo_labels,
                )
                origin = existing_origin or ClubGoodsOrigin.objects.create(
                    collector=target_user,
                    club=source.club,
                    source_item=source,
                    personal_goods=result,
                    first_source_snapshot=snapshot,
                )
                if origin.club_id is None:
                    origin.club = source.club
                if origin.personal_goods_id != result.id:
                    origin.personal_goods = result
                    origin.save(update_fields=["club", "personal_goods", "updated_at"])
                elif origin.club_id == source.club_id:
                    origin.save(update_fields=["club", "updated_at"])
                ClubGoodsImportEvent.objects.create(
                    origin=origin,
                    operation=ClubGoodsImportEvent.OPERATION_CREATED,
                    quantity_added=values.get("quantity", 1),
                    source_snapshot=snapshot,
                    goods_snapshot=GoodsDetailSerializer(result, context={"request": request}).data,
                    effective_at=(
                        timezone.now()
                        if result.status in ELIGIBLE_GOODS_STATUSES
                        else None
                    ),
                )
                response_status = status.HTTP_201_CREATED
                merged = False
        from apps.admin_api.services import audit_admin_action

        audit_admin_action(
            request,
            action="club.goods_import",
            resource_type="club_goods",
            resource_id=source.pk,
            summary=(
                f"导入社团谷子到个人谷仓：{getattr(result, 'name', '')}"
                f"（{'合并数量' if merged else '新建'}）"
            ),
            changes={
                "source_item_id": str(source.pk),
                "club_id": source.club_id,
                "personal_goods_id": str(result.pk),
                "target_user_id": getattr(target_user, "id", None),
                "merged": merged,
                "cross_user": getattr(request.user, "id", None)
                != getattr(target_user, "id", None),
            },
            subject_user=target_user,
        )
        response_payload = GoodsDetailSerializer(result, context={"request": request}).data
        response_payload["merged"] = merged
        return Response(response_payload, status=response_status)


class PublicClubGoodsDetailView(APIView):
    permission_classes = [AllowAny]
    throttle_scope = "club_public_read"

    def get(self, request, pk, goods_id):
        club = get_object_or_404(_public_club_queryset(), pk=pk)
        item = get_object_or_404(
            ClubCatalogItem.objects.select_related("club", "ip", "category", "theme").prefetch_related(
                "characters__ip", "additional_photos"
            ),
            pk=goods_id,
            club=club,
            publication_status=ClubCatalogItem.PUBLICATION_LISTED,
        )
        return Response(ClubCatalogPublicSerializer(item, context={"request": request}).data)
