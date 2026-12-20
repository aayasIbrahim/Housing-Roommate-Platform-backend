import type { IQuery } from "../interfaces";

export interface IPaginationOptions {
  query: Pick<IQuery, "page" | "limit" | "sortBy" | "sortOrder">;
  allowedSortFields: readonly string[];
  defaultSortBy: string;
  defaultSortOrder?: "asc" | "desc";
  defaultLimit?: number;
  maxLimit?: number;
}

export interface IPaginationResult {
  page: number;
  limit: number;
  skip: number;
  sortBy: string;
  sortOrder: "asc" | "desc";
}

export const getPagination = ({
  query,
  allowedSortFields,
  defaultSortBy,
  defaultSortOrder = "desc",
  defaultLimit = 10,
  maxLimit = 100,
}: IPaginationOptions): IPaginationResult => {
  const page = Math.max(Number(query.page) || 1, 1);
  const limit = Math.min(
    Math.max(Number(query.limit) || defaultLimit, 1),
    maxLimit,
  );
  const requestedSortBy = String(query.sortBy ?? "");
  const sortBy = allowedSortFields.includes(requestedSortBy)
    ? requestedSortBy
    : defaultSortBy;
  const sortOrder =
    query.sortOrder === "asc" || query.sortOrder === "desc"
      ? query.sortOrder
      : defaultSortOrder;

  return {
    page,
    limit,
    skip: (page - 1) * limit,
    sortBy,
    sortOrder,
  };
};

export const buildPaginationMeta = (
  page: number,
  limit: number,
  total: number,
) => ({
  page,
  limit,
  total,
  totalPages: Math.ceil(total / limit),
});
