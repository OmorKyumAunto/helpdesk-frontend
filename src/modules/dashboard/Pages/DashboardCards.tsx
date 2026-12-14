import { Card, Col, Row } from "antd";
import { FaComputer } from "react-icons/fa6";
import { LuUsers2, LuClock, LuWrench } from "react-icons/lu";
import { MdOutlineAssignmentTurnedIn } from "react-icons/md";
import { useSelector } from "react-redux";
import { useGetMeQuery } from "../../../app/api/userApi";
import { RootState } from "../../../app/store/store";
import {
  useGetAllDashboardQuery,
  useGetDashboardAssetDataForAdminQuery,
  useGetDashboardDistributedAssetDataForAdminQuery,
} from "../api/dashboardEndPoints";
import {
  useGetSupportLoansQuery,
  useGetRepairsQuery,
} from "../../assets/api/assetsEndPoint";
import GraphChartV2 from "../components/GraphChartV2";
import CategoryPieChart from "../components/CategoryPieChat";
import TicketPieChart from "../components/TicketPieChart";
import AnnouncementSlider from "../components/AnnouncementSlider";
import SupportSummaryTile from "../components/SupportSummaryTile";
import KpiStrip, { TKpi } from "../components/KpiStrip";
import StaffGreeting from "../components/StaffGreeting";
import EmployeeDashboard from "../components/EmployeeDashboard";
import "../components/dashboard-ui.css";

/**
 * Defined at MODULE scope, not inside DashboardCards. When these lived inside
 * the component, every re-render (each of the ~6 queries resolving in waves)
 * created a fresh component identity, so React remounted every card and the CSS
 * entrance animation replayed — which looked like the dashboard "reloading"
 * two or three times on load.
 */
const ChartCard = ({
  title,
  children,
  delay = 0,
}: {
  title: string;
  children: React.ReactNode;
  delay?: number;
}) => (
  <div className="dsec dfade" style={{ animationDelay: `${delay}ms` }}>
    <Card size="small" className="dash-card" title={title}>
      {children}
    </Card>
  </div>
);

const DashboardCards = () => {
  const { roleId } = useSelector((state: RootState) => state.userSlice);
  // Admin-only data — skipped for employees (role 3), who neither render it nor
  // have permission for these endpoints, so they don't fire forbidden calls.
  const isEmployee = roleId === 3;
  const { data: asset } = useGetDashboardAssetDataForAdminQuery(
    {},
    { skip: isEmployee }
  );
  const { data: distributedAsset } =
    useGetDashboardDistributedAssetDataForAdminQuery({}, { skip: isEmployee });
  const { data } = useGetAllDashboardQuery(undefined, { skip: isEmployee });
  const { data: profile } = useGetMeQuery();
  const { data: support } = useGetSupportLoansQuery(undefined, {
    skip: isEmployee,
  });
  const { data: repairs } = useGetRepairsQuery(undefined, {
    skip: isEmployee,
  });
  const { role_id } = profile?.data || {};

  // Data expressions preserved verbatim.
  const totalAsset =
    role_id === 2 ? asset?.data?.user_count || 0 : data?.data?.total_asset || 0;
  const totalDisbursed =
    role_id === 2
      ? distributedAsset?.data?.employee_assign_asset_count || 0
      : data?.data?.total_assign_asset || 0;
  const supportTotal = Number(support?.summary?.total) || 0;
  const repairTotal = Number(repairs?.summary?.total) || 0;

  const adminKpis: TKpi[] = [
    {
      to: "/assets/list",
      tone: "violet",
      label: "Total Asset",
      value: totalAsset,
      icon: <FaComputer />,
    },
    {
      to: "/employee/list",
      tone: "amber",
      label: "Total Employee",
      value: data?.data?.total_employee || 0,
      icon: <LuUsers2 />,
    },
    {
      to: "/assets/distributed",
      tone: "green",
      label: "Disbursements",
      value: totalDisbursed,
      icon: <MdOutlineAssignmentTurnedIn />,
    },
    {
      to: "/assets/support",
      tone: "blue",
      label: "On Support",
      value: supportTotal,
      icon: <LuClock />,
    },
    {
      to: "/assets/under-repair",
      tone: "amber",
      label: "Under Repair",
      value: repairTotal,
      icon: <LuWrench />,
    },
  ];

  return (
    <div className="dash">
      {/* the same greeting card for every role; employees get it inside EmployeeDashboard */}
      {roleId !== 3 && <StaffGreeting />}

      {roleId !== 3 ? (
        /* ===================== Admin / Super Admin / Unit Super Admin ===================== */
        <>
          {/* Compact metric strip */}
          <div style={{ marginTop: 14 }}>
            <KpiStrip items={adminKpis} />
          </div>

          {/* Big charts get the room. On Support takes the prominent
              top-right slot beside the trend chart. */}
          <Row style={{ marginTop: 16 }} gutter={[16, 16]}>
            <Col xs={24} lg={15}>
              <ChartCard title="Stock vs Disbursement" delay={260}>
                <GraphChartV2 />
              </ChartCard>
            </Col>
            <Col xs={24} lg={9}>
              <ChartCard title="Assets by Category" delay={320}>
                <CategoryPieChart />
              </ChartCard>
            </Col>

            {/* Secondary band: on support · ticket status · announcements */}
            <Col xs={24} md={12} lg={8}>
              <div className="dsec dfade" style={{ animationDelay: "380ms" }}>
                <SupportSummaryTile compact />
              </div>
            </Col>
            <Col xs={24} md={12} lg={8}>
              <ChartCard title="Ticket Status" delay={440}>
                <TicketPieChart />
              </ChartCard>
            </Col>
            <Col xs={24} md={24} lg={8}>
              <ChartCard title="📢 Announcements" delay={500}>
                <AnnouncementSlider />
              </ChartCard>
            </Col>
          </Row>
        </>
      ) : (
        /* ===================== Employee ===================== */
        <EmployeeDashboard />
      )}
    </div>
  );
};

export default DashboardCards;
