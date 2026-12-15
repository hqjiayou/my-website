package com.mywebsite.admin.exception;

import com.mywebsite.common.enums.ErrorCode;
import com.mywebsite.common.exception.BusinessException;

/**
 * Publish / 设为线上的前置条件 {@code expectedLiveRevisionNo} 与服务端当前 live 不一致。
 *
 * <p>仍是 {@link ErrorCode#CONFLICT}（HTTP 409）；与「无变更 / 已是 live」的 409 靠响应
 * {@code data.currentLiveRevisionNo} 是否存在来区分（common 的 {@link BusinessException} 不携带 data，
 * 所以由 admin handler 对本子类单独输出）。
 */
public class AdminLiveRevisionConflictException extends BusinessException {

    private final int currentLiveRevisionNo;

    /** @param currentLiveRevisionNo 服务端当前 live 修订号；从未发布＝0 */
    public AdminLiveRevisionConflictException(int currentLiveRevisionNo) {
        super(ErrorCode.CONFLICT);
        this.currentLiveRevisionNo = currentLiveRevisionNo;
    }

    public int getCurrentLiveRevisionNo() {
        return currentLiveRevisionNo;
    }
}
