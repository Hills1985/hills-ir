// HILLS v6.2.0 — True 4-Stage Intra-ALU Cut Pipeline PE (II=1, Critical-Path Balanced)
module iot_kalman_anomaly_2out_stagecut_pe (
  input  wire               clk,
  input  wire               rst_n,
  input  wire               s_axis_tvalid,
  output wire               s_axis_tready,
  input  wire signed [31:0] raw_sample_q16,
  input  wire signed [31:0] prev_est_q16,
  input  wire signed [31:0] gain_q16,
  input  wire signed [31:0] thresh_q16,
  output wire               m_axis_tvalid,
  input  wire               m_axis_tready,
  output reg  signed [31:0] out0_o,
  output reg  signed [31:0] out1_o
);
  reg [3:0] vld_sr;
  reg signed [31:0] st1_raw_sample_q16;
  reg signed [31:0] st2_raw_sample_q16;
  reg signed [31:0] st3_raw_sample_q16;
  reg signed [31:0] st1_prev_est_q16;
  reg signed [31:0] st2_prev_est_q16;
  reg signed [31:0] st3_prev_est_q16;
  reg signed [31:0] st1_gain_q16;
  reg signed [31:0] st2_gain_q16;
  reg signed [31:0] st3_gain_q16;
  reg signed [31:0] st1_thresh_q16;
  reg signed [31:0] st2_thresh_q16;
  reg signed [31:0] st3_thresh_q16;
  reg signed [31:0] st1_k_clamped;
  reg signed [31:0] st2_k_clamped;
  reg signed [31:0] st3_k_clamped;
  reg signed [31:0] st1_innov;
  reg signed [31:0] st2_innov;
  reg signed [31:0] st3_innov;
  reg signed [31:0] st2_est_q16;
  reg signed [31:0] st3_est_q16;
  reg signed [31:0] st3_err_abs;
  reg signed [31:0] st3_wake_irq;
  wire pipe_en = m_axis_tready || !vld_sr[3];
  assign s_axis_tready = pipe_en;
  assign m_axis_tvalid = vld_sr[3];
  wire signed [31:0] __clp_0 = ($signed(gain_q16) < $signed(32'sd1024)) ? 32'sd1024 : (($signed(gain_q16) > $signed(32'sd65536)) ? 32'sd65536 : gain_q16);
  wire signed [31:0] __w_k_clamped = __clp_0;
  wire signed [32:0] __ss_1 = $signed(raw_sample_q16) - $signed(prev_est_q16);
  wire signed [31:0] __ssb_1 = (__ss_1 > 33'sd2147483647) ? 32'sd2147483647 : ((__ss_1 < -33'sd2147483648) ? -32'sd2147483648 : __ss_1[31:0]);
  wire signed [31:0] __w_innov = __ssb_1;
  wire signed [63:0] __mrp_2 = $signed(st1_k_clamped) * $signed(st1_innov);
  wire signed [47:0] __mrq_2 = __mrp_2[63:16];
  wire [15:0] __mrr_2 = __mrp_2[15:0];
  wire signed [48:0] __mri_2 = __mrq_2 + ((__mrr_2 > 16'd32768 || (__mrr_2 == 16'd32768 && __mrq_2[0])) ? 49'sd1 : 49'sd0);
  wire signed [31:0] __mro_2 = (__mri_2 > 49'sd2147483647) ? 32'sd2147483647 : ((__mri_2 < -49'sd2147483648) ? -32'sd2147483648 : __mri_2[31:0]);
  wire signed [32:0] __sa_3 = $signed(st1_prev_est_q16) + $signed(__mro_2);
  wire signed [31:0] __sad_3 = (__sa_3 > 33'sd2147483647) ? 32'sd2147483647 : ((__sa_3 < -33'sd2147483648) ? -32'sd2147483648 : __sa_3[31:0]);
  wire signed [31:0] __w_est_q16 = __sad_3;
  wire signed [32:0] __ss_4 = $signed(st2_raw_sample_q16) - $signed(st2_est_q16);
  wire signed [31:0] __ssb_4 = (__ss_4 > 33'sd2147483647) ? 32'sd2147483647 : ((__ss_4 < -33'sd2147483648) ? -32'sd2147483648 : __ss_4[31:0]);
  wire signed [31:0] __abs_5 = (__ssb_4 == -32'sd2147483648) ? 32'sd2147483647 : ((__ssb_4 < 32'sd0) ? -$signed(__ssb_4) : __ssb_4);
  wire signed [31:0] __w_err_abs = __abs_5;
  wire signed [31:0] __clp_6 = ($signed(st2_thresh_q16) < $signed(32'sd4096)) ? 32'sd4096 : (($signed(st2_thresh_q16) > $signed(32'sd2147483647)) ? 32'sd2147483647 : st2_thresh_q16);
  wire signed [31:0] __w_wake_irq = ($signed(__w_err_abs) >= $signed(__clp_6) ? 32'sd1 : 32'sd0);
  wire signed [31:0] __ret_w_0 = st3_est_q16;
  wire signed [31:0] __ret_w_1 = st3_wake_irq;
  always @(posedge clk or negedge rst_n) begin
    if (!rst_n) begin
      vld_sr <= 4'b0;
      st1_raw_sample_q16 <= 32'sd0;
      st2_raw_sample_q16 <= 32'sd0;
      st3_raw_sample_q16 <= 32'sd0;
      st1_prev_est_q16 <= 32'sd0;
      st2_prev_est_q16 <= 32'sd0;
      st3_prev_est_q16 <= 32'sd0;
      st1_gain_q16 <= 32'sd0;
      st2_gain_q16 <= 32'sd0;
      st3_gain_q16 <= 32'sd0;
      st1_thresh_q16 <= 32'sd0;
      st2_thresh_q16 <= 32'sd0;
      st3_thresh_q16 <= 32'sd0;
      st1_k_clamped <= 32'sd0;
      st2_k_clamped <= 32'sd0;
      st3_k_clamped <= 32'sd0;
      st1_innov <= 32'sd0;
      st2_innov <= 32'sd0;
      st3_innov <= 32'sd0;
      st2_est_q16 <= 32'sd0;
      st3_est_q16 <= 32'sd0;
      st3_err_abs <= 32'sd0;
      st3_wake_irq <= 32'sd0;
      out0_o <= 32'sd0;
      out1_o <= 32'sd0;
    end else if (pipe_en) begin
      vld_sr <= {vld_sr[2:0], s_axis_tvalid};
      st1_raw_sample_q16 <= raw_sample_q16;
      st2_raw_sample_q16 <= st1_raw_sample_q16;
      st3_raw_sample_q16 <= st2_raw_sample_q16;
      st1_prev_est_q16 <= prev_est_q16;
      st2_prev_est_q16 <= st1_prev_est_q16;
      st3_prev_est_q16 <= st2_prev_est_q16;
      st1_gain_q16 <= gain_q16;
      st2_gain_q16 <= st1_gain_q16;
      st3_gain_q16 <= st2_gain_q16;
      st1_thresh_q16 <= thresh_q16;
      st2_thresh_q16 <= st1_thresh_q16;
      st3_thresh_q16 <= st2_thresh_q16;
      st1_k_clamped <= __w_k_clamped;
      st2_k_clamped <= st1_k_clamped;
      st3_k_clamped <= st2_k_clamped;
      st1_innov <= __w_innov;
      st2_innov <= st1_innov;
      st3_innov <= st2_innov;
      st2_est_q16 <= __w_est_q16;
      st3_est_q16 <= st2_est_q16;
      st3_err_abs <= __w_err_abs;
      st3_wake_irq <= __w_wake_irq;
      out0_o <= __ret_w_0;
      out1_o <= __ret_w_1;
    end
  end
endmodule
