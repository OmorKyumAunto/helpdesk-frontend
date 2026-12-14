import { useGetMeQuery } from "../../../app/api/userApi";
import { GreetingCard } from "./EmployeeDashVariants";
import { useWeather } from "./useWeather";

/** The greeting for Super Admin (1), Admin (2), Unit Super Admin (4) and role 5: the same card as the
    employee dashboard, with a plain welcome line (no ticket count; the user asked for none on these roles). */
const StaffGreeting = () => {
  const { data: profile } = useGetMeQuery();
  const { weather } = useWeather();
  return (
    <GreetingCard
      name={profile?.data?.name}
      open={0}
      solved={0}
      devices={0}
      loaded
      weather={weather}
      subText="Welcome back. Here is today's IT at a glance."
    />
  );
};

export default StaffGreeting;
