export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ErrorDetail {
  field?: string;
  message: string;
}

export interface SuccessBody<T = unknown> {
  success: true;
  message: string;
  data: T | null;
  pagination?: Pagination;
}

export interface ErrorBody {
  success: false;
  message: string;
  errors: ErrorDetail[];
  code?: string;
  requestId?: string;
}
