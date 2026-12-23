/* eslint-disable @typescript-eslint/no-explicit-any */
import { Card, Col, Row, Form, Input, Button, Select } from "antd";
import { SendOutlined } from "@ant-design/icons";
import { useDispatch } from "react-redux";
import { useCreateComplexLocationMutation } from "../api/complexlocationEndPoint";
import { useEffect } from "react";
import { setCommonModal } from "../../../app/slice/modalSlice";
import { useGetActiveComplexesQuery, useGetActiveComplexesforUnitSuperAdminQuery } from "../api/complexEndPoint";
import { useGetMeQuery } from "../../../app/api/userApi";


const CreateLocation = () => {
  const dispatch = useDispatch();
  const [form] = Form.useForm();
  const { data: { data: profile } = {} } = useGetMeQuery();
  const { data: complexData, isLoading: complexIsLoading } = useGetActiveComplexesQuery({
    status: "active",
    limit: 1000, // the server gives 50 when no limit is sent
  });

  const { data: UnitsuperAdminData, isLoading: superAdminIsLoading } = useGetActiveComplexesforUnitSuperAdminQuery({
    status: "active",

  },
    { skip: profile?.role_id !== 4 }
  );

  const [create, { isLoading, isSuccess }] = useCreateComplexLocationMutation();

  const onFinish = (value: any) => {
    create(value);
  };

  useEffect(() => {
    if (isSuccess) {
      dispatch(setCommonModal());
      form.resetFields();
    }
  }, [isSuccess]);

  return (
    <Row justify="center" align="middle" style={{ maxWidth: "auto" }}>
      <Col xs={24} sm={24} md={24} lg={24} xl={24}>
        <Form layout="vertical" form={form} onFinish={onFinish}>
          <Card
            className="border"
            style={{
              marginBottom: "1rem",
              marginTop: "1rem",
            }}
          >
            <Row align={"middle"} gutter={[5, 16]}>
              <Col xs={24} sm={24}>
                <Form.Item
                  name="building_id"
                  rules={[{ required: true }]}
                  label="Building"
                  required
                >
                  <Select
                    style={{ width: "100%" }}
                    loading={complexIsLoading || superAdminIsLoading}
                    placeholder="Select Building"
                    showSearch
                    optionFilterProp="children"
                    filterOption={(
                      input: string,
                      option?: { label: string; value: number }
                    ) =>
                      (option?.label ?? "").toLowerCase().includes(input.toLowerCase())
                    }
                    options={(profile?.role_id === 4
                      ? UnitsuperAdminData?.data
                      : complexData?.data
                    )?.map((unit: any) => ({
                      value: unit.id,
                      // the Super Admin picks from every unit, and some names repeat
                      label:
                        profile?.role_id === 1 && unit.unit_name
                          ? `${unit.name} (${unit.unit_name})`
                          : unit.name,
                    }))}
                    allowClear
                  />
                </Form.Item>
              </Col>

              <Col xs={24} sm={24}>
                <Form.Item
                  name="name"
                  rules={[{ required: true }]}
                  label="Complex Location"
                  required
                >
                  <Input placeholder="Enter Complex Location" type="text" />
                </Form.Item>
              </Col>
            </Row>
          </Card>
          <Form.Item>
            <div style={{ textAlign: "end" }}>
              <Button
                htmlType="submit"
                type="primary"
                icon={<SendOutlined />}
                loading={isLoading}
              >
                Create
              </Button>
            </div>
          </Form.Item>
        </Form>
      </Col>
    </Row>
  );
};

export default CreateLocation;
