export interface IViewDashboard {
  total_member: {
    total_pending: string;
    total_active: string;
    total_inactive: string;
  };
}
export interface IDashboardGraphData {
  month: string;
  total_assign_asset: number;
  total_asset: number;
}
export interface IDashboardCalenderData {
  id: number;
  title: string;
  color: string;
  start_date: string;
  end_date: string;
  created_at: string;
  status: string;
  type: string;
  date: string;
  time: string;
  application_name: string;
  application_id: number;
}
export interface INotification {
  id: number;
  member_id: number;
  notification_type: string;
  related_id: number;
  message: string;
  read_status: boolean;
  created_at: string;
}
export interface IPieChartDataForAdmin {
  accessories_count: number;
  laptop_count: number;
  monitor_count: number;
  desktop_count: number;
  printer_count: number;
}

/** A colleague on the employee dashboard (birthday or new joiner); photo null shows initials. */
export interface IHighlightPerson {
  id: number;
  name: string;
  employee_id: string;
  designation: string | null;
  department: string | null;
  photo: string | null;
  /** birthdays: "MM-DD" and how many days away (0 = today) */
  md?: string;
  in_days?: number;
  /** new joiners: "YYYY-MM-DD" */
  joined?: string;
}

export interface IEmployeeHighlights {
  unit_name?: string;
  department?: string;
  birthdays: IHighlightPerson[];
  birthday_count?: number;
  new_joiners: IHighlightPerson[];
  my_birthday_today: boolean;
}
